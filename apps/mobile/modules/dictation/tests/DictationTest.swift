import AVFoundation
import Speech

// Run by tests/check-ios.sh on a Mac. No microphone, no speech and no phone: the recognizers are
// doubles and the sound is generated in memory.
@main
struct DictationTest {
  static func main() async throws {
    attempts()
    transcripts()
    states()
    problems()
    offline()
    try conversion()
    if #available(iOS 26, macOS 26, *) { await analyzer() }
    print("All rules hold")
  }

  @MainActor final class Phone: Recognizer {
    var calls: [String] = []
    var report: @MainActor (DictationEvent) -> Void = { _ in }
    func start(_ report: @escaping @MainActor (DictationEvent) -> Void) {
      calls.append("start")
      self.report = report
    }
    func finish() { calls.append("finish") }
    func release() { calls.append("release") }
  }

  struct Sent: Equatable {
    let id: Int
    let event: DictationEvent
  }

  @MainActor final class World {
    var phones: [Phone] = []
    var sent: [Sent] = []
    lazy var dictation = Dictation(
      recognizer: {
        self.phones.append(Phone())
        return self.phones[self.phones.count - 1]
      },
      send: { self.sent.append(Sent(id: $0, event: $1)) }
    )
    func start(_ id: Int) -> Phone {
      dictation.start(id)
      return phones[phones.count - 1]
    }
    func got(_ id: Int, _ events: DictationEvent...) -> Bool {
      sent == events.map { Sent(id: id, event: $0) }
    }
  }

  @MainActor static func attempts() {
    let whole = World()
    let phone = whole.start(1)
    phone.report(.listening)
    phone.report(.interim("Zwei"))
    whole.dictation.finish(1)
    whole.dictation.finish(1)
    phone.report(.final("Zwei Dichtungen"))
    phone.report(.final("Zwei Dichtungen"))
    phone.report(.error(.failed, code: "late"))
    precondition(
      whole.got(1, .listening, .interim("Zwei"), .processing, .final("Zwei Dichtungen")),
      "An attempt ends once: \(whole.sent)")
    precondition(phone.calls == ["start", "finish", "release"], "It releases once: \(phone.calls)")

    let cancelled = World()
    let old = cancelled.start(1)
    cancelled.dictation.cancel(1)
    precondition(old.calls == ["start", "release"], "Cancel releases its own recognizer")
    // iOS never reports the end of the cancelled attempt.
    let next = cancelled.start(2)
    old.report(.final("alt"))
    old.report(.error(.failed, code: "late"))
    cancelled.dictation.finish(1)
    cancelled.dictation.cancel(1)
    precondition(cancelled.sent.isEmpty, "A late event of the old attempt reaches nobody")
    precondition(next.calls == ["start"], "The old attempt cannot touch the new recognizer")
    next.report(.final("neu"))
    precondition(cancelled.got(2, .final("neu")), "The new attempt keeps its own words")

    let replaced = World()
    let first = replaced.start(1)
    _ = replaced.start(2)
    precondition(first.calls == ["start", "release"], "A new start releases the old recognizer")

    let left = World()
    let open = left.start(1)
    left.dictation.interrupt()
    left.dictation.interrupt()
    precondition(left.got(1, .error(.interrupted, code: "background")), "The background ends an open microphone")
    precondition(open.calls == ["start", "release"], "and releases it")

    let spoken = World()
    let done = spoken.start(1)
    spoken.dictation.finish(1)
    spoken.dictation.interrupt()
    done.report(.final("fertig"))
    precondition(spoken.got(1, .processing, .final("fertig")), "Words already spoken still arrive")

    let tapped = World()
    tapped.dictation.interrupt()
    tapped.dictation.start(1)
    precondition(
      tapped.got(1, .error(.interrupted, code: "background")) && tapped.phones.isEmpty,
      "A start that arrives in the background is refused")
    tapped.dictation.resume()
    precondition(tapped.start(2).calls == ["start"], "Back on the screen it works again")

    let torn = World()
    let last = torn.start(1)
    torn.dictation.close()
    last.report(.final("alt"))
    precondition(torn.sent.isEmpty && last.calls == ["start", "release"], "Teardown is silent and releases")
  }

  static func transcripts() {
    var words = Transcript()
    precondition(words.add("Zwei", settled: false) == "Zwei")
    precondition(words.add("Zwei Dichtungen.", settled: true) == "Zwei Dichtungen.")
    precondition(words.add(" Ein", settled: false) == "Zwei Dichtungen. Ein", "A pause keeps the words before it")
    let silence = DictationProblem(failure: .nothingHeard, code: "1110")
    precondition(words.end(silence) == .final("Zwei Dichtungen."), "Silence at the end loses nothing")
    let broken = DictationProblem(failure: .failed, code: "x")
    precondition(words.end(broken) == .error(.failed, code: "x"))
    precondition(words.add("", settled: true) == "Zwei Dichtungen.", "An empty last piece adds nothing")
    precondition(Transcript().end() == .error(.nothingHeard, code: "empty"))
  }

  static func states() {
    let german = Locale(identifier: "DE_de")
    let others = ["de", "de-AT", "de-CH", "de-DE-x-test", "en-DE"].map { Locale(identifier: $0) }
    precondition(isGerman(german) && !others.contains(where: isGerman))
    precondition(
      legacyState(german, supportsOnDeviceRecognition: true) == .unclear("capabilityOnly"),
      "Being able to is no proof that German is there")
    precondition(legacyState(german, supportsOnDeviceRecognition: false) == .unsupported)
    precondition(
      legacyState(others[0], supportsOnDeviceRecognition: true) == .unsupported,
      "The keyboard's language is not German")
    precondition(
      ModelState.unclear("statusDisagrees").answer == ["model": "unclear", "reason": "statusDisagrees"])
    guard #available(iOS 26, macOS 26, *) else { return }
    precondition(analyzerState(.installed, installed: others + [german]) == .installed)
    precondition(analyzerState(.installed, installed: others) == .unclear("statusDisagrees"))
    precondition(
      analyzerState(.supported, installed: [german]) == .unclear("notAssignedToApp"),
      "German of the phone is not yet German of this app")
    precondition(analyzerState(.supported, installed: others) == .missing)
    precondition(analyzerState(.downloading, installed: others) == .downloading)
    precondition(analyzerState(.downloading, installed: [german]) == .unclear("statusDisagrees"))
    precondition(analyzerState(.unsupported, installed: others) == .unsupported)
  }

  static func problems() {
    func failure(_ domain: String, _ code: Int) -> DictationFailure {
      legacyProblem(NSError(domain: domain, code: code)).failure
    }
    precondition(failure("kLSRErrorDomain", 102) == .modelMissing)
    precondition(failure("kLSRErrorDomain", 201) == .dictationOff)
    precondition(failure("kAFAssistantErrorDomain", 1110) == .nothingHeard)
    precondition(failure("kAFAssistantErrorDomain", 1700) == .permission)
    precondition(failure("NSOSStatusErrorDomain", 102) == .failed, "Another domain's number means nothing")
    guard #available(iOS 26, macOS 26, *) else { return }
    precondition(analyzerProblem(SFSpeechError(.noModel)).failure == .modelMissing)
    precondition(analyzerProblem(SFSpeechError(.assetLocaleNotAllocated)).failure == .modelMissing)
    precondition(analyzerProblem(SFSpeechError(.audioReadFailed)).failure == .failed)
    let own = DictationProblem(failure: .notAvailable, code: "state")
    precondition(analyzerProblem(own) == own)
  }

  static func offline() {
    precondition(offlineRequest().requiresOnDeviceRecognition, "No request may use the network")
  }

  static func format(_ rate: Double, _ kind: AVAudioCommonFormat) -> AVAudioFormat {
    guard let format = AVAudioFormat(commonFormat: kind, sampleRate: rate, channels: 1, interleaved: false)
    else { preconditionFailure("No format") }
    return format
  }

  /// A tenth of a second of a 440 Hz tone, like a buffer of the microphone.
  static func tone() -> AVAudioPCMBuffer {
    guard let tone = AVAudioPCMBuffer(pcmFormat: format(48_000, .pcmFormatFloat32), frameCapacity: 4_800),
      let samples = tone.floatChannelData?[0]
    else { preconditionFailure("No sound") }
    tone.frameLength = 4_800
    for i in 0..<4_800 { samples[i] = 0.5 * sin(2 * .pi * 440 * Float(i) / 48_000) }
    return tone
  }

  static func conversion() throws {
    let converter = SoundConverter(to: format(16_000, .pcmFormatInt16))
    var frames = 0
    var loudest: Int16 = 0
    let tenth = tone()
    for _ in 0..<600 {
      guard let part = try converter.convert(tenth), let samples = part.int16ChannelData?[0] else { continue }
      frames += Int(part.frameLength)
      for i in 0..<Int(part.frameLength) { loudest = max(loudest, samples[i]) }
    }
    // The converter holds back its own delay, at most 20 ms. One lost frame per buffer would exceed that.
    precondition((0..<320).contains(960_000 - frames), "A minute stays a minute: \(frames)")
    precondition(loudest > 12_000 && loudest < 20_000, "The tone stays as loud: \(loudest)")

    // Apple's converter refuses one sample per second.
    var problem: DictationProblem?
    do { _ = try SoundConverter(to: format(1, .pcmFormatInt16)).convert(tenth) } catch {
      problem = error as? DictationProblem
    }
    precondition(problem == .init(failure: .failed, code: "converter"), "Sound that cannot be converted is an error")
  }

  @MainActor final class Tone: SoundSource {
    var starts = 0
    func start(
      _ use: @escaping @Sendable (AVAudioPCMBuffer) -> Void, interrupted: @escaping @MainActor (String) -> Void
    ) throws {
      starts += 1
      for _ in 0..<5 { use(DictationTest.tone()) }
    }
    func stop() {}
  }

  /// Uses what this Mac has and installs nothing. Without German the attempt must end before any sound.
  @available(iOS 26, macOS 26, *)
  @MainActor static func analyzer() async {
    guard let transcriber = await germanTranscriber() else { return print("This Mac does not know German") }
    let state = await analyzerState(of: transcriber)
    let sound = Tone()
    let recognizer = AnalyzerRecognizer(sound: sound)
    let (events, writer) = AsyncStream<DictationEvent>.makeStream()
    recognizer.start { event in
      writer.yield(event)
      if event == .listening { recognizer.finish() }
      if event.isLast { writer.finish() }
    }
    var got: [DictationEvent] = []
    for await event in events { got.append(event) }
    recognizer.release()
    print("German on this Mac: \(state), attempt: \(got)")
    if state == .missing {
      precondition(got == [.error(.modelMissing, code: "state")] && sound.starts == 0, "No model, no sound")
    }
  }
}
