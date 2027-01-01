package werkflow.dictation;

import android.content.Intent;
import android.speech.ModelDownloadListener;
import android.speech.SpeechRecognizer;
import java.util.concurrent.Executor;
import java.util.function.Consumer;

/** Asks Android 14 and newer for the German model. The end is null, or why there will be no model. */
final class GermanDownload implements ModelDownloadListener {
  private final Runnable askUnheard;
  private final Consumer<Integer> end;

  private GermanDownload(Runnable askUnheard, Consumer<Integer> end) {
    this.askUnheard = askUnheard;
    this.end = end;
  }

  static void start(SpeechRecognizer recognizer, Intent speech, Executor main, Consumer<Integer> end) {
    recognizer.triggerModelDownload(
        speech, main, new GermanDownload(() -> recognizer.triggerModelDownload(speech), end));
  }

  @Override public void onProgress(int completedPercent) {}
  @Override public void onSuccess() { end.accept(null); }
  @Override public void onScheduled() { end.accept(null); }

  @Override public void onError(int error) {
    if (error != SpeechRecognizer.ERROR_CANNOT_LISTEN_TO_DOWNLOAD_EVENTS) {
      end.accept(error);
      return;
    }
    // A service that knows only the request of Android 13 answers this and loads nothing. The connection
    // stands and works in order, so that request goes out before a destroy() that follows.
    askUnheard.run();
    end.accept(null);
  }
}
