import ExpoModulesCore

/// The rules are in FieldEdit.swift. This only finds the field: React gives each mounted one its own tag.
public final class TextInsertionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WerkFlowTextInsertion")

    AsyncFunction("note") { [weak self] (tag: Int) -> [String: Any]? in
      let view = self?.appContext?.findView(withTag: tag, ofType: UIView.self)
      let place: Place? = MainActor.assumeIsolated {
        guard let field = textView(in: view) else { return nil }
        return FieldEdit.note(field)
      }
      return place.map { ["text": $0.text, "start": $0.selection.lowerBound, "end": $0.selection.upperBound] }
    }.runOnQueue(.main)

    AsyncFunction("insert") {
      [weak self] (tag: Int, text: String, start: Int, end: Int, limit: Int?, words: String) -> String in
      let view = self?.appContext?.findView(withTag: tag, ofType: UIView.self)
      let noted = Place(text: text, selection: NSRange(location: start, length: end - start))
      let answer: Insertion = MainActor.assumeIsolated {
        guard let field = textView(in: view) else { return .gone }
        return FieldEdit.insert(words, at: noted, in: field, limit: limit)
      }
      return answer.rawValue
    }.runOnQueue(.main)
  }
}

/// React Native puts its text view directly into the view that carries the tag.
@MainActor
private func textView(in view: UIView?) -> UITextView? {
  view?.subviews.first { $0 is UITextView } as? UITextView
}
