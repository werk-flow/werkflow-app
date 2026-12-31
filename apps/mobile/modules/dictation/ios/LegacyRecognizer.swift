import AVFoundation
@preconcurrency import Speech

/// The codes Apple documents at
/// https://developer.apple.com/documentation/speech/sfspeechrecognitiontask/error
func legacyProblem(_ error: any Error) -> DictationProblem {
  let problem = error as NSError
  let failure: DictationFailure
  switch (problem.domain, problem.code) {
  case ("kLSRErrorDomain", 102): failure = .modelMissing
  case ("kLSRErrorDomain", 201): failure = .dictationOff
  case ("kAFAssistantErrorDomain", 1110): failure = .nothingHeard
  case ("kAFAssistantErrorDomain", 1700): failure = .permission
  default: failure = .failed
  }
  return DictationProblem(failure: failure, code: "\(problem.domain) \(problem.code)")
}

func offlineRequest() -> SFSpeechAudioBufferRecognitionRequest {
  let request = SFSpeechAudioBufferRecognitionRequest()
  // Without it the sound would go to Apple.
  request.requiresOnDeviceRecognition = true
  request.shouldReportPartialResults = true
  request.addsPunctuation = true
  return request
}

/// iPhone before iOS 26.
@MainActor final class LegacyRecognizer: Recognizer {
  private let sound: any SoundSource
  private let request = offlineRequest()
  private var task: SFSpeechRecognitionTask?
  private var transcript = Transcript()

  init(sound: any SoundSource) {
    self.sound = sound
  }

  func start(_ report: @escaping @MainActor (DictationEvent) -> Void) {
    guard SFSpeechRecognizer.authorizationStatus() == .authorized else {
      return report(.error(.permission, code: "speech"))
    }
    // The request honours its offline rule only on a recognizer that supports it.
    guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "de-DE")),
      isGerman(recognizer.locale), recognizer.supportsOnDeviceRecognition
    else { return report(.error(.notAvailable, code: "noRecognizer")) }

    task = recognizer.recognitionTask(with: request) { @Sendable [weak self] result, error in
      let words = result?.bestTranscription.formattedString
      let isLast = result?.isFinal ?? false
      // From iOS 18 the words start over after a pause, and only the metadata marks that
      // (https://developer.apple.com/forums/thread/762952).
      var isSettled = isLast
      if #available(iOS 18, macOS 15, *), let spoken = result?.speechRecognitionMetadata {
        isSettled = isSettled || spoken.speechDuration > 0
      }
      let problem = error.map(legacyProblem)
      // The recognizer reports on the main queue unless told otherwise.
      MainActor.assumeIsolated {
        guard let self else { return }
        if let words {
          let all = self.transcript.add(words, settled: isSettled)
          if !isLast, !all.isEmpty { report(.interim(all)) }
        }
        if isLast {
          report(self.transcript.end())
        } else if let problem {
          report(self.transcript.end(problem))
        }
      }
    }
    do {
      try sound.start({ [request] in request.append($0) }) { report(.error(.interrupted, code: $0)) }
      report(.listening)
    } catch {
      let problem = error as? DictationProblem ?? legacyProblem(error)
      report(.error(problem.failure, code: problem.code))
    }
  }

  func finish() {
    sound.stop()
    request.endAudio()
  }

  func release() {
    sound.stop()
    request.endAudio()
    task?.cancel()
    task = nil
  }
}
