package werkflow.insertion;

import static android.view.inputmethod.BaseInputConnection.getComposingSpanStart;
import static android.view.inputmethod.BaseInputConnection.removeComposingSpans;

import android.text.Editable;
import android.text.InputFilter;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;

/** Puts words at a noted place of a text field, as one edit of the field's own text. Runs on the UI thread. */
final class FieldEdit {
  /** All that stood in the field, and its selection, counted in UTF-16 units. */
  static final class Place {
    final String text;
    final int start;
    final int end;

    Place(String text, int start, int end) {
      this.text = text;
      this.start = start;
      this.end = end;
    }
  }

  /**
   * Android keyboards keep the last word as a composition until a space follows. The person has moved on
   * to speaking, so the word is finished: only the keyboard's mark goes, not a letter.
   */
  static Place note(EditText field) {
    if (getComposingSpanStart(field.getText()) >= 0) {
      removeComposingSpans(field.getText());
      restartInput(field);
    }
    return place(field);
  }

  /** Answers `inserted`, or why the field stays as it is. */
  static String insert(EditText field, Place noted, String words) {
    if (!field.isAttachedToWindow()) return "gone";
    if (!field.isEnabled()) return "locked";
    Place now = place(field);
    if (!now.text.equals(noted.text)) return "changed";
    if (now.start != noted.start || now.end != noted.end) return "moved";
    if (splitsPair(now.text, now.start) || splitsPair(now.text, now.end)) return "split";
    String result = now.text.substring(0, now.start) + words + now.text.substring(now.end);
    // The field's own LengthFilter would keep the beginning of the words and drop the rest. The limit that
    // JavaScript knows can be a step ahead of it.
    for (InputFilter filter : field.getFilters()) {
      if (filter instanceof InputFilter.LengthFilter length && result.length() > length.getMax()) return "full";
    }

    Editable text = field.getText();
    // A keyboard may have marked the word at the cursor again, although nobody typed.
    removeComposingSpans(text);
    // React Native reads the cursor during the edit. Collapsed before it, the cursor moves with the words.
    field.setSelection(now.end);
    if (!result.equals(now.text)) text.replace(now.start, now.end, words);
    // Cuts off the keyboard's old connection: a call still on its way would write over the words.
    restartInput(field);
    return "inserted";
  }

  private static Place place(EditText field) {
    String text = field.getText().toString();
    int start = field.getSelectionStart(), end = field.getSelectionEnd();
    // Without a cursor the words go to the end, where React Native starts it.
    if (start < 0 || end < 0) return new Place(text, text.length(), text.length());
    return new Place(text, Math.min(start, end), Math.max(start, end));
  }

  private static boolean splitsPair(String text, int at) {
    return at > 0 && at < text.length()
        && Character.isSurrogatePair(text.charAt(at - 1), text.charAt(at));
  }

  private static void restartInput(EditText field) {
    field.getContext().getSystemService(InputMethodManager.class).restartInput(field);
  }
}
