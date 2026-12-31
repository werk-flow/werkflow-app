import Foundation

/// The words are those of src/dictation/engine.ts.
enum DictationFailure: String {
  case permission, modelMissing, notAvailable, dictationOff, nothingHeard, interrupted, failed
}

enum DictationEvent: Equatable {
  case listening
  case interim(String)
  case processing
  case final(String)
  case error(DictationFailure, code: String)

  var isLast: Bool {
    switch self {
    case .final, .error: return true
    case .listening, .interim, .processing: return false
    }
  }
}

struct DictationProblem: Error, Equatable {
  let failure: DictationFailure
  let code: String
}

/// One recognizer for one attempt. It is used once.
@MainActor protocol Recognizer: AnyObject {
  func start(_ report: @escaping @MainActor (DictationEvent) -> Void)
  /// Turns the microphone off and lets the final words come.
  func finish()
  /// Releases the microphone and the recognition at once, in every state.
  func release()
}

/// One dictation at a time. Each attempt has its own recognizer, whose report knows the attempt's
/// number, so a late event of an old attempt cannot pass for one of the new.
@MainActor final class Dictation {
  private let recognizer: @MainActor () -> any Recognizer
  private let send: @MainActor (Int, DictationEvent) -> Void
  private var current: (id: Int, recognizer: any Recognizer, processing: Bool)?
  private var away = false

  init(
    recognizer: @escaping @MainActor () -> any Recognizer,
    send: @escaping @MainActor (Int, DictationEvent) -> Void
  ) {
    self.recognizer = recognizer
    self.send = send
  }

  func start(_ id: Int) {
    close()
    guard !away else {
      // The tap was still on its way when the app left the screen.
      send(id, .error(.interrupted, code: "background"))
      return
    }
    let next = recognizer()
    current = (id, next, false)
    next.start { [weak self] event in self?.receive(id, event) }
  }

  func finish(_ id: Int) {
    guard let current, current.id == id, !current.processing else { return }
    current.recognizer.finish()
    receive(id, .processing)
  }

  func cancel(_ id: Int) {
    if current?.id == id { close() }
  }

  /// The app leaves the screen. Words already spoken may still arrive: their microphone is off.
  func interrupt() {
    away = true
    guard let current, !current.processing else { return }
    receive(current.id, .error(.interrupted, code: "background"))
  }

  func resume() {
    away = false
  }

  /// Drops the attempt without a word.
  func close() {
    let old = current
    current = nil
    old?.recognizer.release()
  }

  private func receive(_ id: Int, _ event: DictationEvent) {
    guard current?.id == id else { return }
    if event == .processing { current?.processing = true }
    if event.isLast { close() }
    send(id, event)
  }
}

/// iOS settles the words in pieces and repeats only the open one.
struct Transcript {
  private var settled = ""

  mutating func add(_ words: String, settled isSettled: Bool) -> String {
    let all = join(words)
    if isSettled { settled = all }
    return all
  }

  private func join(_ words: String) -> String {
    let next = words.trimmingCharacters(in: .whitespacesAndNewlines)
    if settled.isEmpty || next.isEmpty { return settled + next }
    return settled + " " + next
  }

  /// Silence after a pause does not undo the words before it.
  func end(_ problem: DictationProblem = .init(failure: .nothingHeard, code: "empty")) -> DictationEvent {
    problem.failure == .nothingHeard && !settled.isEmpty
      ? .final(settled) : .error(problem.failure, code: problem.code)
  }
}
