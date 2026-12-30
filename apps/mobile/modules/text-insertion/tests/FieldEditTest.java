package werkflow.insertion;

import static android.view.inputmethod.BaseInputConnection.getComposingSpanStart;
import static org.junit.Assert.*;

import android.app.Activity;
import android.content.Context;
import android.os.Looper;
import android.text.InputFilter;
import android.text.InputType;
import android.text.Selection;
import android.text.SpannableString;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.view.inputmethod.InputMethodManager;
import android.widget.FrameLayout;
import com.android.internal.inputmethod.IRemoteInputConnection;
import com.android.internal.inputmethod.InputConnectionCommandHeader;
import com.facebook.react.bridge.BridgeReactContext;
import com.facebook.react.uimanager.DisplayMetricsHolder;
import com.facebook.react.uimanager.events.EventDispatcher;
import com.facebook.react.uimanager.events.EventDispatcherProvider;
import com.facebook.react.views.text.ReactTextUpdate;
import com.facebook.react.views.textinput.ReactEditText;
import com.facebook.react.views.textinput.ReactTextChangedEvent;
import com.facebook.react.views.textinput.ReactTextInputTextWatcher;
import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.List;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.Implementation;
import org.robolectric.annotation.Implements;
import org.robolectric.util.ReflectionHelpers;
import org.robolectric.util.ReflectionHelpers.ClassParameter;

/** The rules on React Native's own field. Everything after its native change event is missing here. */
@RunWith(RobolectricTestRunner.class)
@Config(manifest = Config.NONE, sdk = 36, shadows = FieldEditTest.Keyboard.class)
public class FieldEditTest {
  private static final String TEXT = "🔧 alt\nÖl";

  /** Notes what stood in the field at each restart, and ends the old connection as Android's own class does. */
  @Implements(InputMethodManager.class)
  public static class Keyboard {
    static final List<String> restarts = new ArrayList<>();
    static IRemoteInputConnection served;

    @Implementation
    protected void restartInput(View view) {
      restarts.add(((ReactEditText) view).getText().toString());
      if (served != null) ReflectionHelpers.callInstanceMethod(served, "deactivate");
      served = null;
    }
  }

  private static final class Host extends BridgeReactContext implements EventDispatcherProvider {
    /** Text and cursor of each change. Android sends two for one edit and React Native joins them. */
    final List<String> changes = new ArrayList<>();

    Host(Context context) { super(context); }

    @Override public boolean isBridgeless() { return true; }

    @Override public EventDispatcher getEventDispatcher() {
      return (EventDispatcher) Proxy.newProxyInstance(
          getClass().getClassLoader(), new Class<?>[] {EventDispatcher.class}, (proxy, method, args) -> {
            var event = (ReactTextChangedEvent) args[0];
            assertTrue(event.canCoalesce());
            String text = ReflectionHelpers.getField(event, "text");
            int start = ReflectionHelpers.getField(event, "selectionStart");
            int end = ReflectionHelpers.getField(event, "selectionEnd");
            changes.add(text + "|" + start + "-" + end);
            return null;
          });
    }
  }

  private Host host;
  private FrameLayout screen;
  private ReactEditText field;

  @Before public void mount() {
    var activity = Robolectric.buildActivity(Activity.class).setup().get();
    host = new Host(activity);
    DisplayMetricsHolder.initDisplayMetrics(host);
    screen = new FrameLayout(activity);
    activity.setContentView(screen);
    field = new ReactEditText(host);
    field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
    screen.addView(field);
    field.setText(TEXT);
    field.setSelection(3, 6);
    field.addTextChangedListener(new ReactTextInputTextWatcher(host, field));
    Keyboard.restarts.clear();
    Keyboard.served = null;
  }

  private String insert(FieldEdit.Place place, String words) {
    return FieldEdit.insert(field, place, null, words);
  }

  private InputConnection keyboard() {
    return field.onCreateInputConnection(new EditorInfo());
  }

  private boolean composing() {
    return getComposingSpanStart(field.getText()) >= 0;
  }

  private void shows(String text, int start, int end) {
    assertEquals(text, field.getText().toString());
    assertEquals(start, field.getSelectionStart());
    assertEquals(end, field.getSelectionEnd());
  }

  private void refuses(String reason, FieldEdit.Place place, Integer limit, String words) {
    String text = field.getText().toString();
    int start = field.getSelectionStart(), end = field.getSelectionEnd();
    host.changes.clear();
    Keyboard.restarts.clear();
    assertEquals(reason, FieldEdit.insert(field, place, limit, words));
    shows(text, start, end);
    assertEquals(List.of(), host.changes);
    assertEquals(List.of(), Keyboard.restarts);
  }

  @Test public void replacesTheSelectionAtTheExactLimitAndLeavesTheCursorBehindTheWords() {
    // The field's own filter counts the same way, so nothing is cut.
    field.setFilters(new InputFilter[] {new InputFilter.LengthFilter(11)});
    var place = FieldEdit.note(field);
    refuses("full", place, 11, "Tür🔩!");
    assertEquals("inserted", FieldEdit.insert(field, place, 11, "Tür🔩"));
    shows("🔧 Tür🔩\nÖl", 8, 8);
    assertEquals(List.of("🔧 Tür🔩\nÖl|8-8", "🔧 Tür🔩\nÖl|8-8"), host.changes);
  }

  @Test public void insertsAtTheCursorOnce() {
    field.setSelection(6);
    var place = FieldEdit.note(field);
    assertEquals("inserted", insert(place, "e Tür"));
    shows("🔧 alte Tür\nÖl", 11, 11);
    refuses("changed", place, null, "e Tür");
  }

  @Test public void aFieldNobodyTouchedTakesTheWordsAtItsEnd() {
    screen.removeView(field);
    field = new ReactEditText(host);
    screen.addView(field);
    field.maybeSetTextFromState$ReactAndroid(new ReactTextUpdate(new SpannableString(TEXT), 0, 0, 0, 0));
    assertEquals("inserted", insert(FieldEdit.note(field), " neu"));
    shows("🔧 alt\nÖl neu", 13, 13);
    Selection.removeSelection(field.getText());
    assertEquals("inserted", insert(FieldEdit.note(field), "e"));
    shows("🔧 alt\nÖl neue", 14, 14);
  }

  @Test public void aSelectionMadeBackwardsIsTheSameSelection() {
    field.setSelection(6, 3);
    assertEquals("inserted", insert(FieldEdit.note(field), "neu"));
    shows("🔧 neu\nÖl", 6, 6);
  }

  @Test public void theSameWordsOnlyMoveTheCursor() {
    assertEquals("inserted", insert(FieldEdit.note(field), "alt"));
    shows(TEXT, 6, 6);
    assertEquals(List.of(), host.changes);
  }

  @Test public void aMovedCursorRefuses() {
    var place = FieldEdit.note(field);
    field.setSelection(3, 5);
    refuses("moved", place, null, "neu");
    field.setSelection(4, 6);
    refuses("moved", place, null, "neu");
  }

  @Test public void typingRefusesEvenWithTheOldSelection() {
    var place = FieldEdit.note(field);
    field.getText().replace(3, 6, "Gas");
    field.setSelection(3, 6);
    refuses("changed", place, null, "neu");
  }

  @Test public void aLockedFieldAndAGoneFieldRefuse() {
    var place = FieldEdit.note(field);
    field.setEnabled(false);
    refuses("locked", place, null, "neu");
    field.setEnabled(true);
    screen.removeView(field);
    refuses("gone", place, null, "neu");
  }

  @Test public void neverSplitsACharacter() {
    field.setSelection(0, 1);
    refuses("split", FieldEdit.note(field), null, "neu");
    field.setSelection(1, 2);
    refuses("split", FieldEdit.note(field), null, "neu");
  }

  @Test public void aPlaceWithoutACompositionLeavesTheKeyboardAlone() {
    FieldEdit.note(field);
    assertEquals(List.of(), Keyboard.restarts);
  }

  @Test public void notingEndsTheCompositionAndChangesNothingElse() {
    field.setSelection(6);
    assertTrue(keyboard().setComposingRegion(3, 6));
    var place = FieldEdit.note(field);
    assertFalse(composing());
    shows(TEXT, 6, 6);
    assertEquals(List.of(), host.changes);
    assertEquals(List.of(TEXT), Keyboard.restarts);
    assertEquals("inserted", insert(place, "e Tür"));
    shows("🔧 alte Tür\nÖl", 11, 11);
  }

  @Test public void aWordMarkedAgainWithoutTypingStillTakesTheWords() {
    field.setSelection(6);
    var place = FieldEdit.note(field);
    assertTrue(keyboard().setComposingRegion(3, 6));
    assertEquals("inserted", insert(place, "e Tür"));
    assertFalse(composing());
    shows("🔧 alte Tür\nÖl", 11, 11);
    assertEquals(2, host.changes.size());
    // Only after the edit: the old connection must not outlive it.
    assertEquals(List.of("🔧 alte Tür\nÖl"), Keyboard.restarts);
  }

  @Test public void typingOnInACompositionRefusesAndKeepsIt() {
    field.setSelection(6);
    var place = FieldEdit.note(field);
    var connection = keyboard();
    connection.setComposingRegion(3, 6);
    connection.setComposingText("alte", 1);
    refuses("changed", place, null, " Tür");
    shows("🔧 alte\nÖl", 7, 7);
    assertTrue(composing());
  }

  @Test public void aLateCallOfTheOldKeyboardConnectionChangesNothing() throws Exception {
    field.setSelection(6);
    var place = FieldEdit.note(field);
    IRemoteInputConnection keyboard = ReflectionHelpers.callConstructor(
        ReflectionHelpers.loadClass(getClass().getClassLoader(), "android.view.inputmethod.RemoteInputConnectionImpl")
            .asSubclass(IRemoteInputConnection.class),
        ClassParameter.from(Looper.class, Looper.getMainLooper()),
        ClassParameter.from(InputConnection.class, keyboard()),
        ClassParameter.from(InputMethodManager.class, field.getContext().getSystemService(InputMethodManager.class)),
        ClassParameter.from(View.class, field));
    Keyboard.served = keyboard;
    var call = new InputConnectionCommandHeader(0);
    keyboard.setComposingRegion(call, 3, 6);
    // The keyboard reaches the field through this connection.
    assertTrue(composing());
    assertEquals("inserted", insert(place, "e Tür"));
    host.changes.clear();
    keyboard.setComposingText(call, "alten", 1);
    keyboard.commitText(call, "alten ", 1);
    assertFalse(composing());
    shows("🔧 alte Tür\nÖl", 11, 11);
    assertEquals(List.of(), host.changes);
  }
}
