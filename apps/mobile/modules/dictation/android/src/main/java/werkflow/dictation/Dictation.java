package werkflow.dictation;

import android.content.Intent;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.SpeechRecognizer;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import java.util.function.Supplier;

/**
 * One dictation at a time. Each attempt has its own recognizer and its own listener, which knows the
 * attempt's number, so a late event of an old attempt cannot pass for one of the new. Android calls
 * the listener on the main thread, and so does the module here.
 */
final class Dictation {
  private final Supplier<SpeechRecognizer> recognizers;
  private final Intent speech;
  private final Consumer<Map<String, Object>> send;
  private Attempt current;

  Dictation(Supplier<SpeechRecognizer> recognizers, Intent speech, Consumer<Map<String, Object>> send) {
    this.recognizers = recognizers;
    this.speech = speech;
    this.send = send;
  }

  void start(int id) {
    close();
    SpeechRecognizer recognizer;
    try {
      recognizer = recognizers.get();
    } catch (UnsupportedOperationException none) {
      send.accept(error(id, "notAvailable", "noRecognizer"));
      return;
    }
    current = new Attempt(id, recognizer);
    recognizer.setRecognitionListener(current);
    recognizer.startListening(speech);
  }

  void finish(int id) {
    if (current == null || current.id != id || current.processing) return;
    if (!current.ready) {
      // Android would still run the start it has queued, and open the microphone after all.
      drop("nothingHeard", "early");
      return;
    }
    current.recognizer.stopListening();
    current.onEndOfSpeech();
  }

  void cancel(int id) {
    if (current != null && current.id == id) close();
  }

  /** The app leaves the screen. Words already spoken may still arrive: their microphone is off. */
  void interrupt() {
    if (current != null && !current.processing) drop("interrupted", "background");
  }

  private void drop(String reason, String code) {
    int id = current.id;
    close();
    send.accept(error(id, reason, code));
  }

  /** Drops the attempt without a word. */
  void close() {
    if (current == null) return;
    SpeechRecognizer recognizer = current.recognizer;
    current = null;
    recognizer.cancel();
    recognizer.destroy();
  }

  private static Map<String, Object> event(int id, String type) {
    Map<String, Object> event = new HashMap<>();
    event.put("attempt", id);
    event.put("type", type);
    return event;
  }

  private static Map<String, Object> error(int id, String reason, String code) {
    Map<String, Object> event = event(id, "error");
    event.put("reason", reason);
    event.put("code", code);
    return event;
  }

  private final class Attempt implements RecognitionListener {
    private final int id;
    private final SpeechRecognizer recognizer;
    private boolean ready;
    private boolean processing;

    Attempt(int id, SpeechRecognizer recognizer) {
      this.id = id;
      this.recognizer = recognizer;
    }

    private void end(Map<String, Object> last) {
      if (current != this) return;
      current = null;
      recognizer.destroy();
      send.accept(last);
    }

    private static String words(Bundle heard) {
      List<String> best = heard.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
      return best == null || best.isEmpty() ? "" : best.get(0).trim();
    }

    private Map<String, Object> text(String type, String words) {
      Map<String, Object> event = event(id, type);
      event.put("text", words);
      return event;
    }

    @Override public void onReadyForSpeech(Bundle params) {
      if (current != this || ready) return;
      ready = true;
      send.accept(event(id, "listening"));
    }

    @Override public void onPartialResults(Bundle heard) {
      String words = words(heard);
      if (current == this && !words.isEmpty()) send.accept(text("interim", words));
    }

    @Override public void onEndOfSpeech() {
      if (current != this || processing) return;
      processing = true;
      send.accept(event(id, "processing"));
    }

    @Override public void onResults(Bundle heard) {
      String words = words(heard);
      end(words.isEmpty() ? error(id, "nothingHeard", "empty") : text("final", words));
    }

    @Override public void onError(int error) {
      String reason;
      switch (error) {
        case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE: reason = "modelMissing"; break;
        case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED: reason = "notAvailable"; break;
        case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: reason = "permission"; break;
        case SpeechRecognizer.ERROR_NO_MATCH:
        case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: reason = "nothingHeard"; break;
        default: reason = "failed";
      }
      end(error(id, reason, String.valueOf(error)));
    }

    @Override public void onBeginningOfSpeech() {}
    @Override public void onRmsChanged(float rms) {}
    @Override public void onBufferReceived(byte[] buffer) {}
    @Override public void onEvent(int type, Bundle params) {}
  }
}
