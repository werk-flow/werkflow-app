import AVFoundation
import Speech

// From the module root, run tests/check-ios.sh.
// Apple documents the model shared with on-device SFSpeechRecognizer at
// https://developer.apple.com/documentation/speech/dictationtranscriber
// Expo 58.2.0's installedLocales mirrors supportedLocales. Check and analyze with the same module.
@main
struct DictationEngineTest {
  static func main() async throws {
    guard #available(iOS 26, macOS 26, *) else {
      print("SpeechAnalyzer unavailable, typing only")
      return
    }
    try await fixtures()
    for cancel in [false, true] {
      guard let locale = await DictationTranscriber.supportedLocales.first(where: isGerman) else {
        print("Host de-DE unsupported, no dictation")
        return
      }
      let module = DictationTranscriber(locale: locale, preset: .shortDictation)
      let status = await AssetInventory.status(forModules: [module])
      let installed = await DictationTranscriber.installedLocales
      let state = dictationState(status, installed)
      print(
        "Host de-DE: asset=\(status), listed=\(installed.contains(where: isGerman)), probe=\(state)"
      )
      guard canAnalyze(module.selectedLocales, state) else {
        print(state == "installed" ? "Host selected locale mismatch" : "Host model not confirmed")
        return
      }
      try await host(module, cancel: cancel)
    }
  }
}

@available(iOS 26, macOS 26, *)
extension DictationEngineTest {
  enum Failure: Error { case noPCM, noInput }

  static func canAnalyze(_ selected: [Locale], _ state: String) -> Bool {
    selected.count == 1 && selected.allSatisfy(isGerman) && state == "installed"
  }

  static func fixtures() async throws {
    let german = Locale(identifier: "de-DE")
    let other = Locale(identifier: "de-AT")
    let ready = dictationState(.installed, [german])
    precondition(canAnalyze([german], ready), "Exact German model should pass")
    precondition(!canAnalyze([other], ready), "Wrong selected locale must block analysis")
    precondition(!canAnalyze([], ready), "No selected locale must block analysis")
    for blocked in [
      dictationState(.installed, [other]), dictationState(.supported, [german]),
      dictationState(.supported, []), dictationState(.downloading, []),
      dictationState(.unsupported, []),
      legacyDictationState(german, supportsOnDeviceRecognition: true),
      legacyDictationState(german, supportsOnDeviceRecognition: false),
      legacyDictationState(other, supportsOnDeviceRecognition: true),
    ] {
      precondition(!canAnalyze([german], blocked), "Must keep typing for \(blocked)")
    }
    print("Fixtures: only a matching installed German model admits analysis")

    guard
      let mono = AVAudioFormat(
        commonFormat: .pcmFormatInt16, sampleRate: 16_000, channels: 1, interleaved: false
      )
    else { throw Failure.noPCM }
    for cancel in [false, true] {
      var events: [String] = []
      let end = CMTime(value: 8_000, timescale: 16_000)
      try await feedSilence(
        mono, cancel: cancel,
        analyze: { input in
          for await _ in input { events.append("input") }
          return end
        },
        finish: { time in
          precondition(time == end, "Finalize through the last consumed sample")
          events.append("finish")
        },
        abort: { events.append("cancel") })
      precondition(events == ["input", cancel ? "cancel" : "finish"], "Wrong analyzer lifecycle")
    }
    var aborted = false
    do {
      try await feedSilence(
        mono, cancel: false, analyze: { _ in nil },
        finish: { _ in preconditionFailure("Cannot finalize unconsumed input") },
        abort: { aborted = true })
      preconditionFailure("Missing input must surface as an error")
    } catch Failure.noInput {
      precondition(aborted, "Missing input must cancel the analyzer")
    }
    print("Simulated analyzer: PCM stream, finish, cancellation and missing input passed")
  }

  static func feedSilence(
    _ format: AVAudioFormat, cancel: Bool,
    analyze: (AsyncStream<AnalyzerInput>) async throws -> CMTime?,
    finish: (CMTime) async throws -> Void, abort: () async -> Void
  ) async throws {
    guard format.sampleRate > 0, format.commonFormat == .pcmFormatInt16, format.channelCount == 1,
      let pcm = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 8_000),
      let samples = pcm.int16ChannelData
    else {
      await abort()
      throw Failure.noPCM
    }
    pcm.frameLength = pcm.frameCapacity
    samples[0].update(repeating: 0, count: Int(pcm.frameLength))
    let (input, writer) = AsyncStream<AnalyzerInput>.makeStream()
    writer.yield(AnalyzerInput(buffer: pcm))
    writer.finish()
    do {
      guard let end = try await analyze(input), end > .zero else { throw Failure.noInput }
      if cancel {
        await abort()
      } else {
        try await finish(end)
      }
    } catch {
      await abort()
      throw error
    }
  }

  static func host(_ module: DictationTranscriber, cancel: Bool) async throws {
    guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [module])
    else { throw Failure.noPCM }

    let analyzer = SpeechAnalyzer(modules: [module])
    async let results: Void = drain(module)
    try await feedSilence(
      format, cancel: cancel, analyze: analyzer.analyzeSequence,
      finish: analyzer.finalizeAndFinish(through:), abort: analyzer.cancelAndFinishNow)
    do {
      try await results
    } catch is CancellationError where cancel {
      // Expected only after explicitly cancelling the analyzer.
    }
    print("Host de-DE: consumed silence, \(cancel ? "cancelled" : "finalized"), results ended")
  }

  static func drain(_ module: DictationTranscriber) async throws {
    for try await _ in module.results {}
  }
}
