package werkflow.dictation;

import android.os.Handler;
import android.speech.RecognitionSupport;
import android.speech.RecognitionSupportCallback;
import android.speech.SpeechRecognizer;
import java.util.List;
import java.util.function.Consumer;

// Both the framework callbacks and close run on the main thread.
final class GermanModelCallback implements RecognitionSupportCallback {
  private final Handler main;
  private Consumer<String> answer;
  private final Runnable ambiguous = () -> finish("indeterminate");
  private boolean waiting;

  GermanModelCallback(Handler main, Consumer<String> answer) {
    this.main = main;
    this.answer = answer;
  }

  private static boolean german(List<String> tags) {
    return tags.stream().anyMatch(tag -> tag.replace('_', '-').equalsIgnoreCase("de-DE"));
  }

  @Override public void onSupportResult(RecognitionSupport support) {
    if (answer == null) return;
    if (german(support.getInstalledOnDeviceLanguages())) finish("installed");
    else if (german(support.getPendingOnDeviceLanguages())) finish("pending");
    else if (german(support.getSupportedOnDeviceLanguages())) finish("missing");
    else finish("unsupported");
  }

  @Override public void onError(int error) {
    if (answer == null) return;
    switch (error) {
      case SpeechRecognizer.ERROR_CANNOT_CHECK_SUPPORT:
        // Some services also send a result. Match expo-speech-recognition's grace
        // without extending it on repeated errors or delaying a hard refusal.
        if (!waiting) {
          waiting = true;
          if (!main.postDelayed(ambiguous, 50)) finish("error");
        }
        break;
      case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE: finish("indeterminate"); break;
      case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED: finish("unsupported"); break;
      default: finish("error");
    }
  }

  private void finish(String state) {
    Consumer<String> receive = answer;
    close();
    if (receive != null) receive.accept(state);
  }

  void close() {
    answer = null;
    if (waiting) main.removeCallbacks(ambiguous);
  }
}
