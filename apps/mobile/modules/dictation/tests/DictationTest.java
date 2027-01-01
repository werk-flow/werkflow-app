package werkflow.dictation;

import android.os.Bundle;
import android.speech.SpeechRecognizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

// Run by tests/check-android.sh. The host scripts the recognizer: its order of events proves
// what the attempt does with them, not what a phone sends.
public final class DictationTest {
  private final List<SpeechRecognizer> made = new ArrayList<>();
  private final List<String> sent = new ArrayList<>();
  private final List<Runnable> waiting = new ArrayList<>();
  private boolean available = true;
  private boolean busy;
  private final Dictation dictation = new Dictation(() -> {
    if (!available) throw new UnsupportedOperationException();
    made.add(new SpeechRecognizer());
    return made.get(made.size() - 1);
  }, this::post, null, this::write);

  // The main thread. Busy, it keeps what is posted behind what already waits.
  private void post(Runnable work) {
    if (busy) waiting.add(work);
    else work.run();
  }

  private void write(Map<String, Object> event) {
    var line = event.get("attempt") + " " + event.get("type");
    for (var key : List.of("text", "reason", "code")) if (event.containsKey(key)) line += " " + event.get(key);
    sent.add(line);
  }

  private SpeechRecognizer unconnected(int attempt) {
    dictation.start(attempt);
    return made.get(made.size() - 1);
  }

  private SpeechRecognizer start(int attempt) {
    var phone = unconnected(attempt);
    phone.connect();
    phone.answer();
    return phone;
  }

  private static void same(String rule, List<String> got, String... expected) {
    if (!got.equals(List.of(expected))) throw new AssertionError(rule + ": expected " + List.of(expected) + ", got " + got);
  }

  private static void wordsArriveOnce() {
    var test = new DictationTest();
    var phone = test.start(1);
    phone.listener.onReadyForSpeech(null);
    phone.listener.onPartialResults(new Bundle(""));
    phone.listener.onPartialResults(new Bundle("Zwei Dicht"));
    test.dictation.finish(1);
    phone.listener.onEndOfSpeech();
    test.dictation.finish(1);
    phone.listener.onResults(new Bundle("Zwei Dichtungen", "Zwei Dichtung"));
    phone.listener.onResults(new Bundle("Zwei Dichtungen"));
    phone.listener.onError(SpeechRecognizer.ERROR_NO_MATCH);
    phone.listener.onPartialResults(new Bundle("spät"));
    same("One attempt ends once", test.sent,
        "1 listening", "1 interim Zwei Dicht", "1 processing", "1 final Zwei Dichtungen");
    same("Its recognizer stops and goes once", phone.calls, "check", "start", "stop", "destroy");
  }

  private static void finishBeforeReady() {
    var test = new DictationTest();
    var phone = test.start(1);
    test.dictation.finish(1);
    test.dictation.interrupt();
    phone.listener.onReadyForSpeech(null);
    phone.listener.onResults(new Bundle("Zwei"));
    same("Nothing was heard before the microphone was on", test.sent, "1 error nothingHeard early");
    same("and it never comes on", phone.calls, "check", "start", "cancel", "destroy");
  }

  private static void endBeforeConnected() {
    for (Consumer<Dictation> end : List.<Consumer<Dictation>>of(
        it -> it.finish(1), it -> it.cancel(1), Dictation::interrupt, Dictation::close)) {
      var early = new DictationTest();
      var phone = early.unconnected(1);
      end.accept(early.dictation);
      phone.connect();
      phone.answer();
      same("An attempt that ended before the service was there never listens", phone.calls, "check", "cancel", "destroy");

      var late = new DictationTest();
      phone = late.unconnected(1);
      phone.connect();
      end.accept(late.dictation);
      phone.answer();
      same("nor one that ended before the answer", phone.calls, "check", "cancel", "destroy");
    }
    var behind = new DictationTest();
    var waits = behind.unconnected(1);
    waits.connect();
    behind.busy = true;
    waits.answer();
    behind.dictation.interrupt();
    behind.waiting.forEach(Runnable::run);
    same("nor one whose pause already waited behind the answer", waits.calls, "check", "cancel", "destroy");
    var twice = new DictationTest();
    var phone = twice.start(1);
    phone.answer();
    same("A second answer starts nothing", phone.calls, "check", "start");
  }

  private static void cancelIsFinal() {
    var test = new DictationTest();
    var old = test.start(1);
    test.dictation.cancel(1);
    test.dictation.cancel(1);
    same("Cancel releases its own recognizer", old.calls, "check", "start", "cancel", "destroy");
    // Android never reports the end of the cancelled attempt.
    var next = test.start(2);
    old.listener.onReadyForSpeech(null);
    old.listener.onResults(new Bundle("alt"));
    old.listener.onError(5);
    test.dictation.finish(1);
    test.dictation.cancel(1);
    same("A late event of the old attempt reaches nobody", test.sent);
    same("The old attempt cannot touch the new recognizer", next.calls, "check", "start");
    next.listener.onResults(new Bundle("neu"));
    same("The new attempt keeps its own words", test.sent, "2 final neu");
  }

  private static void startReplaces() {
    var test = new DictationTest();
    var old = test.start(1);
    test.start(2);
    same("A new start releases the old recognizer", old.calls, "check", "start", "cancel", "destroy");
  }

  private static void errorsHaveAReason() {
    for (var expected : Map.of(
        SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE, "modelMissing",
        SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED, "notAvailable",
        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS, "permission",
        SpeechRecognizer.ERROR_NO_MATCH, "nothingHeard",
        SpeechRecognizer.ERROR_SPEECH_TIMEOUT, "nothingHeard",
        SpeechRecognizer.ERROR_NETWORK_TIMEOUT, "failed",
        99, "failed").entrySet()) {
      var test = new DictationTest();
      var phone = test.start(1);
      phone.listener.onError(expected.getKey());
      same("Reason", test.sent, "1 error " + expected.getValue() + " " + expected.getKey());
      same("An error releases the recognizer", phone.calls, "check", "start", "destroy");
    }
    var silent = new DictationTest();
    silent.start(1).listener.onResults(new Bundle(" "));
    same("No words are no result", silent.sent, "1 error nothingHeard empty");
    var none = new DictationTest();
    none.available = false;
    none.dictation.start(1);
    same("No offline recognizer, no other one", none.sent, "1 error notAvailable noRecognizer");
  }

  private static void leavingTheApp() {
    var test = new DictationTest();
    var phone = test.start(1);
    test.dictation.interrupt();
    test.dictation.interrupt();
    phone.listener.onResults(new Bundle("alt"));
    same("The background ends an open microphone", test.sent, "1 error interrupted background");
    same("and releases it", phone.calls, "check", "start", "cancel", "destroy");

    var spoken = new DictationTest();
    var done = spoken.start(1);
    done.listener.onReadyForSpeech(null);
    spoken.dictation.finish(1);
    spoken.dictation.interrupt();
    done.listener.onResults(new Bundle("fertig"));
    same("Words already spoken still arrive", spoken.sent, "1 listening", "1 processing", "1 final fertig");

    var tapped = new DictationTest();
    tapped.dictation.interrupt();
    tapped.dictation.start(1);
    same("A start that arrives in the background is refused", tapped.sent, "1 error interrupted background");
    same("and asks for no recognizer", tapped.made.stream().map(it -> "made").toList());
    tapped.dictation.resume();
    same("Back on the screen it works again", tapped.start(2).calls, "check", "start");

    var torn = new DictationTest();
    var last = torn.start(1);
    torn.dictation.close();
    last.listener.onResults(new Bundle("alt"));
    same("Teardown is silent", torn.sent);
    same("and releases the recognizer", last.calls, "check", "start", "cancel", "destroy");
  }

  public static void main(String[] args) {
    wordsArriveOnce();
    finishBeforeReady();
    endBeforeConnected();
    cancelIsFinal();
    startReplaces();
    errorsHaveAReason();
    leavingTheApp();
  }
}
