import UIKit

// Run by tests/check-ios.sh in an iPhone simulator, on Apple's own text view. React Native's view around it,
// its change event and the keyboard are missing here.
@main
struct FieldEditTest {
  static let text = "🔧 alt\nÖl"

  @MainActor static func main() {
    words()
    places()
    fields()
    characters()
    refusedEdit()
    keyboard()
    print("All rules hold")
  }

  @MainActor final class Changes: NSObject, UITextViewDelegate {
    var texts: [String] = []
    func textViewDidChange(_ textView: UITextView) { texts.append(textView.text) }
  }

  @MainActor final class Screen {
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 300, height: 300))
    let changes = Changes()
    let field: UITextView

    init(_ text: String = FieldEditTest.text, _ start: Int = 3, _ length: Int = 3, field: UITextView = UITextView()) {
      self.field = field
      field.frame = window.bounds
      window.addSubview(field)
      field.text = text
      field.selectedRange = NSRange(location: start, length: length)
      field.delegate = changes
    }

    func inserts(_ words: String, at place: Place? = nil, limit: Int? = nil) -> Insertion {
      FieldEdit.insert(words, at: place ?? FieldEdit.note(field), in: field, limit: limit)
    }

    func shows(_ rule: String, _ text: String, _ start: Int, _ length: Int = 0) {
      precondition(
        (field.text as NSString).isEqual(to: text) && NSEqualRanges(field.selectedRange, NSRange(location: start, length: length)),
        "\(rule): \(String(describing: field.text)) \(field.selectedRange)")
    }

    func refuses(_ rule: String, _ reason: Insertion, words: String = "neu", at place: Place? = nil, limit: Int? = nil) {
      let before = FieldEdit.note(field)
      changes.texts = []
      let answer = inserts(words, at: place, limit: limit)
      precondition(answer == reason, "\(rule): \(answer)")
      shows(rule, before.text, before.selection.location, before.selection.length)
      precondition(changes.texts.isEmpty, "\(rule): \(changes.texts)")
    }
  }

  @MainActor static func words() {
    let screen = Screen()
    let place = FieldEdit.note(screen.field)
    screen.refuses("Words without room are never cut", .full, words: "Tür🔩!", limit: 11)
    precondition(screen.inserts("Tür🔩", at: place, limit: 11) == .inserted, "The exact limit is room enough")
    screen.shows("The words replace the selection", "🔧 Tür🔩\nÖl", 8)
    precondition(screen.changes.texts == ["🔧 Tür🔩\nÖl"], "One edit is one change: \(screen.changes.texts)")
    screen.refuses("A place takes words once", .changed, words: "Tür🔩", at: place)

    let same = Screen()
    precondition(same.inserts("alt") == .inserted, "The same words are welcome")
    same.shows("The same words only move the cursor", text, 6)
    precondition(same.changes.texts.isEmpty, "The same words change nothing: \(same.changes.texts)")
  }

  @MainActor static func places() {
    let screen = Screen()
    let place = FieldEdit.note(screen.field)
    screen.field.selectedRange = NSRange(location: 3, length: 2)
    screen.refuses("A moved end", .moved, at: place)
    screen.field.selectedRange = NSRange(location: 4, length: 2)
    screen.refuses("A moved start", .moved, at: place)
    screen.field.text = "🔧 Gas\nÖl"
    screen.field.selectedRange = place.selection
    screen.refuses("Typing, even with the old selection", .changed, at: place)

    // The same letter for the eye, one unit longer in the field.
    let umlaut = Screen("u\u{308}x", 0, 0)
    umlaut.refuses("Another umlaut", .changed, at: Place(text: "\u{fc}x", selection: NSRange(location: 0, length: 0)))
  }

  @MainActor static func fields() {
    let screen = Screen(text, 6, 0)
    screen.field.setMarkedText("e", selectedRange: NSRange(location: 1, length: 0))
    precondition(screen.field.markedTextRange != nil, "This field marks text")
    screen.refuses("Marked text", .composing)
    precondition(screen.field.markedTextRange != nil, "Marked text stays marked")
    screen.field.unmarkText()
    screen.field.isEditable = false
    screen.refuses("A locked field", .locked)
    screen.field.isEditable = true
    screen.field.removeFromSuperview()
    screen.refuses("A field that left the screen", .gone)
  }

  @MainActor static func characters() {
    // UIKit may widen a selection inside a character. So the field answers with one here.
    final class Halves: UITextView {
      var half = NSRange(location: 0, length: 1)
      override var selectedRange: NSRange { get { half } set {} }
    }
    let field = Halves()
    let screen = Screen(field: field)
    screen.refuses("A selection that ends inside a character", .split)
    field.half = NSRange(location: 1, length: 1)
    screen.refuses("A selection that starts inside a character", .split)
  }

  /// Stands where iOS has its keyboard.
  @MainActor final class Keyboard: NSObject, UITextInputDelegate {
    var heard: [String] = []
    private func hear(_ event: String, _ input: (any UITextInput)?) {
      heard.append("\(event) \((input as? UITextView)?.text ?? "nothing")")
    }
    func textWillChange(_ input: (any UITextInput)?) { hear("text will", input) }
    func textDidChange(_ input: (any UITextInput)?) { hear("text did", input) }
    func selectionWillChange(_ input: (any UITextInput)?) { hear("selection will", input) }
    func selectionDidChange(_ input: (any UITextInput)?) { hear("selection did", input) }
    @available(iOS 18.4, *)
    func conversationContext(_ context: UIConversationContext?, didChange input: (any UITextInput)?) {}
  }

  @MainActor static func keyboard() {
    let screen = Screen("Thsi", 4, 0)
    let keyboard = Keyboard()
    screen.field.inputDelegate = keyboard
    precondition(screen.inserts(" zwei") == .inserted)
    precondition(
      keyboard.heard.first == "text will Thsi" && keyboard.heard.last == "text did Thsi zwei",
      "The keyboard hears of the edit before and after it: \(keyboard.heard)")
  }

  @MainActor static func refusedEdit() {
    final class Deaf: UITextView {
      override func replace(_ range: UITextRange, withText text: String) {}
    }
    Screen(field: Deaf()).refuses("An edit that never arrived", .changed)
  }
}
