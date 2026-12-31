import AVFoundation

/// Where an attempt gets its sound from: the microphone, or generated sound in a test.
@MainActor protocol SoundSource: AnyObject {
  /// Hands over buffers in memory, on a thread of its own, until `stop`.
  func start(
    _ use: @escaping @Sendable (AVAudioPCMBuffer) -> Void,
    interrupted: @escaping @MainActor (String) -> Void
  ) throws
  func stop()
}

/// The recognizer wants its own format. One converter serves one attempt, on the thread of the sound.
final class SoundConverter: @unchecked Sendable {
  private let target: AVAudioFormat
  private var converter: AVAudioConverter?

  init(to target: AVAudioFormat) {
    self.target = target
  }

  /// Nothing when the converter still holds the sound back. Sound it cannot convert is an error.
  func convert(_ sound: AVAudioPCMBuffer) throws -> AVAudioPCMBuffer? {
    if converter?.inputFormat != sound.format {
      converter = AVAudioConverter(from: sound.format, to: target)
      // Otherwise the first buffer waits for sound that never comes.
      converter?.primeMethod = .none
    }
    let ratio = target.sampleRate / sound.format.sampleRate
    let capacity = AVAudioFrameCount((Double(sound.frameLength) * ratio).rounded(.up)) + 1
    guard let converter, let result = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: capacity)
    else { throw DictationProblem(failure: .failed, code: "converter") }
    // Read once, on this thread, before `convert` returns.
    nonisolated(unsafe) var next: AVAudioPCMBuffer? = sound
    var problem: NSError?
    let status = converter.convert(to: result, error: &problem) { _, state in
      defer { next = nil }
      state.pointee = next == nil ? .noDataNow : .haveData
      return next
    }
    guard status != .error else {
      throw DictationProblem(failure: .failed, code: "conversion \(problem?.code ?? 0)")
    }
    return result.frameLength == 0 ? nil : result
  }
}

#if os(iOS)
  /// The phone's microphone. The sound stays in memory and nothing here can write a file.
  @MainActor final class Microphone: SoundSource {
    private var engine: AVAudioEngine?
    private var observers: [any NSObjectProtocol] = []

    func start(
      _ use: @escaping @Sendable (AVAudioPCMBuffer) -> Void,
      interrupted: @escaping @MainActor (String) -> Void
    ) throws {
      let session = AVAudioSession.sharedInstance()
      guard session.recordPermission == .granted else {
        throw DictationProblem(failure: .permission, code: "microphone")
      }
      let engine = AVAudioEngine()
      self.engine = engine
      try session.setCategory(.record, mode: .measurement)
      try session.setActive(true)
      let input = engine.inputNode
      let format = input.outputFormat(forBus: 0)
      // During a call there is no input, and a tap on it would end the app.
      guard format.sampleRate > 0, format.channelCount > 0 else {
        throw DictationProblem(failure: .interrupted, code: "noInput")
      }
      input.installTap(onBus: 0, bufferSize: 4_096, format: format) { @Sendable sound, _ in use(sound) }
      observe(session, engine, interrupted)
      engine.prepare()
      try engine.start()
    }

    func stop() {
      guard let engine else { return }
      self.engine = nil
      for observer in observers { NotificationCenter.default.removeObserver(observer) }
      observers = []
      engine.inputNode.removeTap(onBus: 0)
      engine.stop()
      try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    private func observe(
      _ session: AVAudioSession, _ engine: AVAudioEngine, _ interrupted: @escaping @MainActor (String) -> Void
    ) {
      func on(_ name: Notification.Name, _ object: AnyObject?, _ code: String) {
        observers.append(
          NotificationCenter.default.addObserver(forName: name, object: object, queue: .main) {
            @Sendable [weak self] note in
            let kind = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
            guard kind != AVAudioSession.InterruptionType.ended.rawValue else { return }
            MainActor.assumeIsolated {
              // After a change of the input the engine has stopped itself, unless it went on.
              guard let self, let running = self.engine, code != "input" || !running.isRunning else { return }
              interrupted(code)
            }
          })
      }
      on(AVAudioSession.interruptionNotification, session, "sound")
      on(AVAudioSession.mediaServicesWereResetNotification, session, "reset")
      on(.AVAudioEngineConfigurationChange, engine, "input")
    }
  }
#endif
