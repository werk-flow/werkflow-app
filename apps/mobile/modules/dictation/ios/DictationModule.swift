import ExpoModulesCore
import Speech

public final class DictationModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WerkFlowDictation")

    AsyncFunction("germanModel") { () async -> String in
      if #available(iOS 26.0, *) {
        guard let locale = await DictationTranscriber.supportedLocales.first(where: isGerman) else {
          return "unsupported"
        }
        let transcriber = DictationTranscriber(locale: locale, preset: .shortDictation)
        let status = await AssetInventory.status(forModules: [transcriber])
        return await dictationState(status, DictationTranscriber.installedLocales)
      }

      // init(locale:) can fall back to the keyboard's language. Even the right
      // recognizer can only establish capability on these iOS versions.
      guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "de-DE")),
        isGerman(recognizer.locale), recognizer.supportsOnDeviceRecognition
      else { return "unsupported" }
      return "indeterminate"
    }
  }
}
