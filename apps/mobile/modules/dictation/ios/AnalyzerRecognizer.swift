import AVFoundation
import Speech

/// The same settings for the check, the installation and the dictation: iOS keeps its files by them.
@available(iOS 26, macOS 26, *)
func germanTranscriber() async -> DictationTranscriber? {
  guard let german = await DictationTranscriber.supportedLocales.first(where: isGerman) else { return nil }
  let transcriber = DictationTranscriber(locale: german, preset: .progressiveShortDictation)
  let chosen = transcriber.selectedLocales
  return !chosen.isEmpty && chosen.allSatisfy(isGerman) ? transcriber : nil
}

@available(iOS 26, macOS 26, *)
func analyzerState(of transcriber: DictationTranscriber) async -> ModelState {
  let status = await AssetInventory.status(forModules: [transcriber])
  return await analyzerState(status, installed: DictationTranscriber.installedLocales)
}

@available(iOS 26, macOS 26, *)
func analyzerProblem(_ error: any Error) -> DictationProblem {
  let failure: DictationFailure
  switch (error as? SFSpeechError)?.code {
  case .noModel, .assetLocaleNotAllocated: failure = .modelMissing
  case .cannotAllocateUnsupportedLocale: failure = .notAvailable
  default: failure = .failed
  }
  let problem = error as NSError
  return error as? DictationProblem
    ?? DictationProblem(failure: failure, code: "\(problem.domain) \(problem.code)")
}

/// iPhone from iOS 26. DictationTranscriber has no network path.
@available(iOS 26, macOS 26, *)
@MainActor final class AnalyzerRecognizer: Recognizer {
  private let sound: any SoundSource
  private let input: AsyncStream<AnalyzerInput>
  private let writer: AsyncStream<AnalyzerInput>.Continuation
  private var analyzer: SpeechAnalyzer?
  private var work: Task<Void, Never>?
  private var finished = false

  init(sound: any SoundSource) {
    self.sound = sound
    (input, writer) = AsyncStream.makeStream()
  }

  func start(_ report: @escaping @MainActor (DictationEvent) -> Void) {
    work = Task {
      do {
        report(try await recognize(report))
      } catch {
        let problem = analyzerProblem(error)
        report(.error(problem.failure, code: problem.code))
      }
    }
  }

  func finish() {
    finished = true
    sound.stop()
    writer.finish()
  }

  func release() {
    finish()
    work?.cancel()
    work = nil
    if let analyzer { Task { await analyzer.cancelAndFinishNow() } }
    analyzer = nil
  }

  private func recognize(_ report: @escaping @MainActor (DictationEvent) -> Void) async throws -> DictationEvent {
    let transcriber = try await readyTranscriber()
    guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber]) else {
      throw DictationProblem(failure: .modelMissing, code: "noFormat")
    }
    let analyzer = SpeechAnalyzer(modules: [transcriber])
    try await analyzer.prepareToAnalyze(in: format)
    // Cancelled or finished while the phone was still getting ready.
    try Task.checkCancellation()
    guard !finished else { return .error(.nothingHeard, code: "early") }
    self.analyzer = analyzer

    async let last = words(of: transcriber, report)
    do {
      let converter = SoundConverter(to: format)
      try sound.start({ [writer] in
        do {
          if let converted = try converter.convert($0) { writer.yield(AnalyzerInput(buffer: converted)) }
        } catch {
          let problem = analyzerProblem(error)
          Task { @MainActor in report(.error(problem.failure, code: problem.code)) }
        }
      }) { report(.error(.interrupted, code: $0)) }
      report(.listening)
      guard let end = try await analyzer.analyzeSequence(input) else {
        throw DictationProblem(failure: .nothingHeard, code: "noSound")
      }
      try await analyzer.finalizeAndFinish(through: end)
    } catch {
      // Ends the results as well, or this would wait for them for ever.
      await analyzer.cancelAndFinishNow()
      throw error
    }
    return try await last
  }

  private func readyTranscriber() async throws -> DictationTranscriber {
    guard let transcriber = await germanTranscriber() else {
      throw DictationProblem(failure: .notAvailable, code: "noTranscriber")
    }
    switch await analyzerState(of: transcriber) {
    case .installed, .unclear: break
    case .missing, .downloading: throw DictationProblem(failure: .modelMissing, code: "state")
    case .unsupported: throw DictationProblem(failure: .notAvailable, code: "state")
    }
    // iOS refuses a language this app has not reserved. A reservation downloads nothing.
    let reserved = await AssetInventory.reservedLocales
    if !reserved.contains(where: isGerman), let german = transcriber.selectedLocales.first {
      try await AssetInventory.reserve(locale: german)
    }
    return transcriber
  }

  private func words(
    of transcriber: DictationTranscriber, _ report: @MainActor (DictationEvent) -> Void
  ) async throws -> DictationEvent {
    // Once the results end, more sound helps nobody, and the analysis must not wait for it.
    defer { writer.finish() }
    var transcript = Transcript()
    for try await result in transcriber.results {
      let all = transcript.add(String(result.text.characters), settled: result.isFinal)
      if !all.isEmpty { report(.interim(all)) }
    }
    return transcript.end()
  }
}

/// Only when the app asks. German that is already on the phone ends at once, without a download.
@available(iOS 26, macOS 26, *)
func installGerman() async throws {
  guard let transcriber = await germanTranscriber() else {
    throw DictationProblem(failure: .notAvailable, code: "noTranscriber")
  }
  try await AssetInventory.assetInstallationRequest(supporting: [transcriber])?.downloadAndInstall()
}
