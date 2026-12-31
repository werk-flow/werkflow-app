package werkflow.dictation;

import android.os.Handler;
import android.speech.RecognitionSupport;
import android.speech.RecognitionSupportCallback;
import android.speech.SpeechRecognizer;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

// Both the framework callbacks and close run on the main thread.
final class GermanModelCallback implements RecognitionSupportCallback {
  private final Handler main;
  private Consumer<Map<String, String>> answer;
  private final Runnable refused = () -> unclear("checkRefused");
  private boolean waiting;

  GermanModelCallback(Handler main, Consumer<Map<String, String>> answer) {
    this.main = main;
    this.answer = answer;
  }

  private static boolean german(List<String> tags) {
    return tags.stream().anyMatch(tag -> tag.replace('_', '-').equalsIgnoreCase("de-DE"));
  }

  // The languages that need a network never count: support.getOnlineLanguages() is not read.
  @Override public void onSupportResult(RecognitionSupport support) {
    if (answer == null) return;
    if (german(support.getInstalledOnDeviceLanguages())) is("installed");
    else if (german(support.getPendingOnDeviceLanguages())) is("downloading");
    else if (german(support.getSupportedOnDeviceLanguages())) is("missing");
    else is("unsupported");
  }

  @Override public void onError(int error) {
    if (answer == null) return;
    switch (error) {
      case SpeechRecognizer.ERROR_CANNOT_CHECK_SUPPORT:
        // Some services also send a result. Give it a moment, without extending that
        // on repeated errors or delaying a hard refusal.
        if (!waiting) {
          waiting = true;
          if (!main.postDelayed(refused, 50)) is("error");
        }
        break;
      case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE: unclear("languageUnavailable"); break;
      case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED: is("unsupported"); break;
      default: is("error");
    }
  }

  private void is(String model) { finish(Map.of("model", model)); }

  private void unclear(String reason) { finish(Map.of("model", "unclear", "reason", reason)); }

  private void finish(Map<String, String> state) {
    Consumer<Map<String, String>> receive = answer;
    close();
    if (receive != null) receive.accept(state);
  }

  void close() {
    answer = null;
    if (waiting) main.removeCallbacks(refused);
  }
}
