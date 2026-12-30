package werkflow.dictation;

import static android.view.inputmethod.BaseInputConnection.getComposingSpanEnd;
import static android.view.inputmethod.BaseInputConnection.getComposingSpanStart;
import static org.junit.Assert.*;

import android.os.Looper;
import android.text.Editable;
import android.text.InputFilter;
import android.text.InputType;
import android.text.Spanned;
import android.text.TextWatcher;
import android.view.inputmethod.EditorInfo;
import com.facebook.react.bridge.BridgeReactContext;
import com.facebook.react.uimanager.DisplayMetricsHolder;
import com.facebook.react.uimanager.events.EventDispatcher;
import com.facebook.react.uimanager.events.EventDispatcherProvider;
import com.facebook.react.views.textinput.ReactEditText;
import com.facebook.react.views.textinput.ReactTextChangedEvent;
import com.facebook.react.views.textinput.ReactTextInputTextWatcher;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.util.ReflectionHelpers;

@RunWith(RobolectricTestRunner.class)
@Config(manifest = Config.NONE, sdk = 36)
public class RangeTest {
  private record Change(int start, int removed, int added) {}
  private record Selection(int start, int end, int revision) {}
  private record Dispatch(String text, int start, int end, int counter) {}

  // Stop before JNI. No Fabric state wrapper, event coalescing or JS runtime here.
  private static final class Host extends BridgeReactContext implements EventDispatcherProvider {
    final List<Dispatch> events = new ArrayList<>();

    Host() { super(RuntimeEnvironment.getApplication()); }
    @Override public boolean isBridgeless() { return true; }

    @Override public EventDispatcher getEventDispatcher() {
      return (EventDispatcher) java.lang.reflect.Proxy.newProxyInstance(
          getClass().getClassLoader(), new Class<?>[] {EventDispatcher.class}, (proxy, method, args) -> {
            assertEquals("dispatchEvent", method.getName());
            var event = (ReactTextChangedEvent) args[0];
            assertEquals("topChange", event.getEventName());
            assertTrue(event.canCoalesce());
            events.add(new Dispatch(
                ReflectionHelpers.getField(event, "text"),
                ReflectionHelpers.getField(event, "selectionStart"),
                ReflectionHelpers.getField(event, "selectionEnd"),
                ReflectionHelpers.getField(event, "eventCount")));
            return null;
          });
    }
  }

  private final List<Change> changes = new ArrayList<>();
  private Host host;
  private ReactEditText field;
  private Editable text;

  @Before public void mount() {
    assertSame(Looper.getMainLooper(), Looper.myLooper());
    host = new Host();
    DisplayMetricsHolder.initDisplayMetrics(host);
    field = new ReactEditText(host);
    field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
    field.setText("🔧 alt\nÖl");
    field.setFilters(new InputFilter[] {new InputFilter.LengthFilter(11)});
    field.setSelection(3, 6);
    text = field.getText();

    // Observe the Editable independently of ReactEditText's listener delegation.
    text.setSpan(new TextWatcher() {
      @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
      @Override public void onTextChanged(CharSequence s, int start, int before, int count) {
        changes.add(new Change(start, before, count));
      }
      @Override public void afterTextChanged(Editable s) {}
    }, 0, text.length(), Spanned.SPAN_INCLUSIVE_INCLUSIVE);
    field.addTextChangedListener(new ReactTextInputTextWatcher(host, field));
  }

  private Selection capture() {
    return new Selection(field.getSelectionStart(), field.getSelectionEnd(), changes.size());
  }

  // Candidate guard only. Android owns the buffer, filtering, span movement and notifications.
  private boolean insert(Selection saved, String words) {
    assertSame(Looper.getMainLooper(), Looper.myLooper());
    int start = saved.start(), end = saved.end();
    if (!saved.equals(capture()) || start < 0 || start > end || end > text.length()
        || getComposingSpanStart(text) >= 0 || words.isEmpty()) return false;
    var encoder = StandardCharsets.UTF_8.newEncoder();
    if (!encoder.canEncode(words) || !encoder.canEncode(text.subSequence(0, start))
        || !encoder.canEncode(text.subSequence(end, text.length()))) return false;
    for (var filter : field.getFilters()) {
      if (filter instanceof InputFilter.LengthFilter
          && filter.filter(words, 0, words.length(), text, start, end) != null) return false;
    }
    if (words.contentEquals(text.subSequence(start, end))) return false;

    // RN samples selection synchronously. Move both endpoints to the old end before replace.
    field.setSelection(end);
    text.replace(start, end, words);
    return true;
  }

  private void untouched(Selection selection) {
    assertEquals("🔧 alt\nÖl", field.getText().toString());
    assertEquals(selection, capture());
    assertTrue(host.events.isEmpty());
  }

  @Test public void exactLimitReplacesOneRangeAndDispatchesTheCollapsedCaret() {
    var saved = capture();
    assertTrue(insert(saved, "Tür🔩"));
    assertFalse(insert(saved, "Tür🔩"));
    assertEquals("🔧 Tür🔩\nÖl", field.getText().toString());
    assertEquals(new Selection(8, 8, 1), capture());
    assertEquals(List.of(new Change(3, 3, 5)), changes);
    assertEquals(List.of(new Dispatch("🔧 Tür🔩\nÖl", 8, 8, 1),
                         new Dispatch("🔧 Tür🔩\nÖl", 8, 8, 2)), host.events);
  }

  @Test public void oneReactWatcherReachesTheSameDelegatorTwice() {
    List<?> listeners = ReflectionHelpers.getField(field, "mListeners");
    assertEquals(2, listeners.size());
    assertSame(listeners.get(0), listeners.get(1));
    assertEquals("TextWatcherDelegator", listeners.get(0).getClass().getSimpleName());
    field.setSelection(2);
    assertTrue(insert(capture(), "!"));
    assertEquals(new Selection(3, 3, 1), capture());
    assertEquals(List.of(new Dispatch("🔧! alt\nÖl", 3, 3, 1),
                         new Dispatch("🔧! alt\nÖl", 3, 3, 2)), host.events);
  }

  @Test public void settingTheCaretAfterReplaceIsTooLateForTheEvent() {
    text.replace(3, 6, "Tür🔩");
    assertEquals(new Selection(3, 8, 1), capture());
    field.setSelection(8);
    assertEquals(new Selection(8, 8, 1), capture());
    assertEquals(List.of(new Dispatch("🔧 Tür🔩\nÖl", 3, 8, 1),
                         new Dispatch("🔧 Tür🔩\nÖl", 3, 8, 2)), host.events);
  }

  @Test public void lengthFilterAloneSilentlyCommitsAPrefix() {
    var saved = capture();
    assertFalse(insert(saved, "Tür🔩!"));
    untouched(saved);
    text.replace(3, 6, "Tür🔩!");
    assertEquals("🔧 Tür🔩\nÖl", text.toString());
    assertEquals(List.of(new Change(3, 3, 5)), changes);
  }

  @Test public void rejectBrokenUtf16AtEitherBoundaryOrInTheFinal() {
    assertFalse(insert(capture(), "\uD83D"));
    untouched(new Selection(3, 6, 0));
    for (var selection : List.of(new Selection(0, 1, 0), new Selection(1, 2, 0))) {
      field.setSelection(selection.start(), selection.end());
      assertFalse(insert(selection, "Öl"));
      untouched(selection);
    }
  }

  @Test public void movingOnlyTheSelectionDoesNotIncrementTheRevision() {
    var saved = capture();
    field.setSelection(9);
    assertFalse(insert(saved, "neu"));
    untouched(new Selection(9, 9, 0));
  }

  @Test public void typingWithTheOriginalSelectionRestoredWinsOverALateFinal() {
    var saved = capture();
    text.replace(3, 6, "neu");
    field.setSelection(3, 6);
    assertFalse(insert(saved, "Gas"));
    assertEquals("🔧 neu\nÖl", text.toString());
    assertEquals(new Selection(3, 6, 1), capture());
    assertEquals(2, host.events.size());
  }

  @Test public void identicalReplacementWouldNotifyAndroidButNotReact() {
    var saved = capture();
    assertFalse(insert(saved, "alt"));
    untouched(saved);
    text.replace(3, 6, "alt");
    assertEquals(List.of(new Change(3, 3, 3)), changes);
    assertTrue(host.events.isEmpty());
  }

  @Test public void compositionStartingAfterCapturePreservesTheImeRange() {
    var saved = capture();
    var connection = field.onCreateInputConnection(new EditorInfo());
    assertTrue(connection.setComposingRegion(3, 6));
    assertEquals(saved, capture());
    assertFalse(insert(saved, "neu"));
    untouched(saved);
    assertEquals(3, getComposingSpanStart(text));
    assertEquals(6, getComposingSpanEnd(text));
    assertTrue(connection.finishComposingText());
    assertTrue(insert(capture(), "neu"));
    assertEquals("🔧 neu\nÖl", text.toString());
  }
}
