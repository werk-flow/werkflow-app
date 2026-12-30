package werkflow.dictation;

import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.SpeechRecognizer;
import java.util.ArrayList;
import java.util.List;

// From the module root, with JDK 17+ and ANDROID_JAR pointing at an API 33+ SDK android.jar:
// out=$(mktemp -d)
// javac -Xlint:all -Werror -cp "$ANDROID_JAR" -d "$out" tests/RecognitionOwnershipTest.java
// java -cp "$out:$ANDROID_JAR" werkflow.dictation.RecognitionOwnershipTest
//
// Real SDK listener interface. The host scripts delivery, text, cleanup and the bridge.
// No Android service runs here. In particular these traces cannot establish callback order.
public final class RecognitionOwnershipTest {
  private record Event(int id, String value) {}

  private final List<Event> bridge = new ArrayList<>();
  private final List<String> accepted = new ArrayList<>();
  private final RecognitionListener shared = new Listener(0);
  private final boolean tagged;
  private int sequence;
  private Recognizer active;
  private int receiving;
  private String field;
  private String syntheticText;

  private RecognitionOwnershipTest(boolean tagged) {
    this.tagged = tagged;
  }

  private final class Recognizer {
    final int id = ++sequence;
    final RecognitionListener listener = tagged ? new Listener(id) : shared;
    int cancels;
    int destroys;

    void result(String text) {
      syntheticText = text;
      listener.onResults(null); // The SDK stub cannot construct a Bundle on the host.
    }
  }

  private final class Listener implements RecognitionListener {
    private final int id;

    Listener(int id) {
      this.id = id;
    }

    private void finish(String value) {
      if (active == null || (tagged && active.id != id)) return;
      bridge.add(new Event(id, value));
      release(false);
    }

    @Override public void onResults(Bundle results) { finish(syntheticText); }
    @Override public void onError(int error) { finish("error"); }
    @Override public void onEndOfSpeech() {} // Speech stopped. A final can still follow.
    @Override public void onBeginningOfSpeech() {}
    @Override public void onReadyForSpeech(Bundle params) {}
    @Override public void onRmsChanged(float rms) {}
    @Override public void onBufferReceived(byte[] buffer) {}
    @Override public void onPartialResults(Bundle partial) {}
    @Override public void onEvent(int type, Bundle params) {}
  }

  private boolean canStart() {
    return receiving == 0 && active == null;
  }

  private Recognizer start(String target) {
    if (!canStart()) throw new AssertionError("Retry blocked for " + target);
    field = target;
    active = new Recognizer();
    receiving = active.id;
    return active;
  }

  private void release(boolean cancel) {
    var owner = active;
    active = null;
    if (cancel) owner.cancels++;
    owner.destroys++;
    // Simulated module end, separate from onEndOfSpeech.
    bridge.add(new Event(tagged ? owner.id : 0, "end"));
  }

  private void cancel() {
    field = null;
    if (tagged) receiving = 0; // Invalidate even if a final already crossed the native boundary.
    if (active != null) release(true);
  }

  private void deliver() {
    for (var event : bridge) {
      if (receiving == 0 || (tagged && event.id != receiving)) continue;
      if (!event.value.equals("end")) {
        if (field == null) continue;
        accepted.add(field + ":" + event.value);
      }
      receiving = 0;
    }
    bridge.clear();
  }

  private void expect(String... outcomes) {
    if (!accepted.equals(List.of(outcomes))) {
      throw new AssertionError("Expected " + List.of(outcomes) + ", got " + accepted);
    }
  }

  private void expectLive(Recognizer b) {
    expect();
    if (active != b || receiving != b.id || b.cancels != 0 || b.destroys != 0) {
      throw new AssertionError("A's callback closed B");
    }
  }

  private void lateNativeFinal() {
    var a = start("A");
    cancel();
    deliver();
    var b = start("B");
    a.result("old-A");
    deliver();
    if (tagged) expectLive(b);
    b.listener.onEndOfSpeech();
    b.result("new-B");
    b.result("duplicate");
    deliver();
    expect(tagged ? "B:new-B" : "B:old-A");
    if (b.destroys != 1) throw new AssertionError("B must be destroyed exactly once");
  }

  private void missingEnd() {
    var a = start("A");
    cancel();
    cancel();
    bridge.clear();
    if (a.cancels != 1 || a.destroys != 1) throw new AssertionError("Cancel must clean up A once");
    if (!tagged) {
      if (canStart()) throw new AssertionError("Control should still be waiting for end");
      return;
    }
    var b = start("B");
    a.listener.onError(SpeechRecognizer.ERROR_CLIENT);
    deliver();
    expectLive(b);
    b.listener.onError(SpeechRecognizer.ERROR_RECOGNIZER_BUSY);
    b.result("after-error");
    deliver();
    expect("B:error");
    if (b.destroys != 1) throw new AssertionError("Error must release B once");
    start("B").result("retry");
    deliver();
    expect("B:error", "B:retry");
  }

  private void delayedBridge(String pending) {
    var a = start("A");
    if (pending.equals("old-A")) a.result(pending);
    if (pending.equals("error")) a.listener.onError(SpeechRecognizer.ERROR_CLIENT);
    cancel();
    if (!bridge.get(0).equals(new Event(a.id, pending))) {
      throw new AssertionError("Missing queued " + pending + " from A");
    }
    var b = start("A"); // Even the same field must reject its previous attempt.
    deliver();
    expectLive(b);
    b.result("retry");
    bridge.add(0, bridge.get(0)); // Duplicate at delivery, after native deduplication.
    deliver();
    expect("A:retry");
  }

  public static void main(String[] args) {
    for (boolean tagged : new boolean[] {false, true}) {
      new RecognitionOwnershipTest(tagged).lateNativeFinal();
      new RecognitionOwnershipTest(tagged).missingEnd();
    }
    for (String pending : List.of("old-A", "error", "end")) {
      new RecognitionOwnershipTest(true).delayedBridge(pending);
    }
  }
}
