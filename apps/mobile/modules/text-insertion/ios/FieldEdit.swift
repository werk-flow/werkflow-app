import UIKit

/// All that stood in the field, and its selection, counted in UTF-16 units.
struct Place: Sendable {
  let text: String
  let selection: NSRange
}

enum Insertion: String {
  case inserted, gone, locked, composing, changed, moved, split, full
}

/// Puts words at a noted place of a text field, as one edit of the field's own text.
@MainActor
enum FieldEdit {
  static func note(_ field: UITextView) -> Place {
    Place(text: field.text, selection: field.selectedRange)
  }

  static func insert(_ words: String, at noted: Place, in field: UITextView, limit: Int?) -> Insertion {
    guard field.window != nil else { return .gone }
    guard field.isEditable else { return .locked }
    // Marked text is an unfinished choice, as with a Japanese keyboard. An edit would end it halfway.
    guard field.markedTextRange == nil else { return .composing }
    let text = field.text as NSString
    let selection = field.selectedRange
    // Swift's own comparison calls "ü" and "u" with a separate umlaut the same. Their positions differ.
    guard text.isEqual(to: noted.text) else { return .changed }
    guard NSEqualRanges(selection, noted.selection) else { return .moved }
    guard !splitsPair(text, selection.location), !splitsPair(text, NSMaxRange(selection)) else { return .split }
    let result = text.replacingCharacters(in: selection, with: words)
    // React Native would keep the beginning of the words and drop the rest.
    if let limit, result.utf16.count > limit { return .full }

    if !text.isEqual(to: result) {
      guard let range = field.selectedTextRange else { return .changed }
      // The keyboard learns of an edit only from this. Otherwise it still corrects the word before the cursor,
      // although the person did not finish it.
      field.inputDelegate?.textWillChange(field)
      field.inputDelegate?.selectionWillChange(field)
      field.replace(range, withText: words)
      field.inputDelegate?.selectionDidChange(field)
      field.inputDelegate?.textDidChange(field)
      // A delegate can turn the edit down or alter it. Then the words stay with the caller.
      guard (field.text as NSString).isEqual(to: result) else { return .changed }
    }
    let behind = NSRange(location: selection.location + words.utf16.count, length: 0)
    if !NSEqualRanges(field.selectedRange, behind) { field.selectedRange = behind }
    return .inserted
  }

  private static func splitsPair(_ text: NSString, _ at: Int) -> Bool {
    at > 0 && at < text.length
      && UTF16.isLeadSurrogate(text.character(at: at - 1)) && UTF16.isTrailSurrogate(text.character(at: at))
  }
}
