import AVFoundation
import ExpoModulesCore
import Speech

/// The rules are in Dictation.swift and GermanModel.swift. This only connects them to the phone.
/// Its own state belongs to the main thread, and Expo lets a module send events from any.
public final class DictationModule: Module, @unchecked Sendable {
  /// Made on the first use, on the main thread.
  @MainActor private lazy var dictation = Dictation(
    recognizer: {
      if #available(iOS 26, *) { return AnalyzerRecognizer(sound: Microphone()) }
      return LegacyRecognizer(sound: Microphone())
    },
    send: { [weak self] attempt, event in self?.sendEvent("onDictation", event.message(attempt)) }
  )

  public func definition() -> ModuleDefinition {
    Name("WerkFlowDictation")
    Events("onDictation")

    AsyncFunction("state") { () async -> [String: String] in
      if #available(iOS 26, *) {
        guard let transcriber = await germanTranscriber() else { return ModelState.unsupported.answer }
        return await analyzerState(of: transcriber).answer
      }
      guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "de-DE")) else {
        return ModelState.unsupported.answer
      }
      return legacyState(
        recognizer.locale, supportsOnDeviceRecognition: recognizer.supportsOnDeviceRecognition
      ).answer
    }

    AsyncFunction("install") { () async throws in
      // Before iOS 26 only the person can load the language, in the settings.
      guard #available(iOS 26, *) else {
        throw DictationProblem(failure: .notAvailable, code: "settings")
      }
      try await installGerman()
    }

    AsyncFunction("permission") { () -> [String: Bool] in permission() }

    AsyncFunction("askPermission") { () async -> [String: Bool] in
      let microphone = await withCheckedContinuation { answer in
        AVAudioSession.sharedInstance().requestRecordPermission { @Sendable in answer.resume(returning: $0) }
      }
      // From iOS 26 the microphone is enough. Before, Apple asks for speech even when it stays on the phone
      // (https://developer.apple.com/documentation/speech/asking-permission-to-use-speech-recognition).
      if #unavailable(iOS 26), microphone {
        await withCheckedContinuation { answer in
          SFSpeechRecognizer.requestAuthorization { @Sendable _ in answer.resume() }
        }
      }
      return permission()
    }

    AsyncFunction("start") { (attempt: Int) in
      MainActor.assumeIsolated { self.dictation.start(attempt) }
    }.runOnQueue(.main)
    AsyncFunction("finish") { (attempt: Int) in
      MainActor.assumeIsolated { self.dictation.finish(attempt) }
    }.runOnQueue(.main)
    AsyncFunction("cancel") { (attempt: Int) in
      MainActor.assumeIsolated { self.dictation.cancel(attempt) }
    }.runOnQueue(.main)

    // iOS calls these two on the main thread. In a task of its own, the end would run behind a start that waits there.
    OnAppEntersForeground { MainActor.assumeIsolated { self.dictation.resume() } }
    OnAppEntersBackground { MainActor.assumeIsolated { self.dictation.interrupt() } }
    // Holds the module until the microphone is off.
    OnAppContextDestroys { Task { @MainActor in self.dictation.close() } }
  }
}

private func permission() -> [String: Bool] {
  let microphone = AVAudioSession.sharedInstance().recordPermission
  var granted = microphone == .granted
  var canAskAgain = microphone == .undetermined
  if #unavailable(iOS 26) {
    let speech = SFSpeechRecognizer.authorizationStatus()
    canAskAgain = microphone != .denied && speech != .denied && speech != .restricted
      && !(granted && speech == .authorized)
    granted = granted && speech == .authorized
  }
  return ["granted": granted, "canAskAgain": canAskAgain]
}

extension DictationEvent {
  fileprivate func message(_ attempt: Int) -> [String: Any] {
    switch self {
    case .listening: return ["attempt": attempt, "type": "listening"]
    case .processing: return ["attempt": attempt, "type": "processing"]
    case .interim(let text): return ["attempt": attempt, "type": "interim", "text": text]
    case .final(let text): return ["attempt": attempt, "type": "final", "text": text]
    case .error(let failure, let code):
      return ["attempt": attempt, "type": "error", "reason": failure.rawValue, "code": code]
    }
  }
}
