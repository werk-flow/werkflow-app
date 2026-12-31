package android.speech;

import android.content.Intent;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executor;

// Records what reaches Android's service. As from Android 14 on, everything asked before the service is
// connected waits in one queue and then runs in order, destroy() included. The constants are Android's.
public final class SpeechRecognizer {
  public static final String RESULTS_RECOGNITION = "results_recognition";
  public static final int ERROR_NETWORK_TIMEOUT = 1;
  public static final int ERROR_SPEECH_TIMEOUT = 6;
  public static final int ERROR_NO_MATCH = 7;
  public static final int ERROR_INSUFFICIENT_PERMISSIONS = 9;
  public static final int ERROR_LANGUAGE_NOT_SUPPORTED = 12;
  public static final int ERROR_LANGUAGE_UNAVAILABLE = 13;
  public static final int ERROR_CANNOT_CHECK_SUPPORT = 14;
  public static final int ERROR_CANNOT_LISTEN_TO_DOWNLOAD_EVENTS = 15;

  public final List<String> calls = new ArrayList<>();
  public RecognitionListener listener;
  public ModelDownloadListener download;
  private final List<Runnable> queue = new ArrayList<>();
  private boolean connected;
  private RecognitionSupportCallback question;

  private void ask(String call) {
    if (connected) calls.add(call);
    else queue.add(() -> calls.add(call));
  }

  public void connect() {
    connected = true;
    queue.forEach(Runnable::run);
    queue.clear();
  }

  // What Android's own service base class answers where the maker did not write a check.
  public void answer() { question.onError(ERROR_CANNOT_CHECK_SUPPORT); }

  public void checkRecognitionSupport(Intent intent, Executor executor, RecognitionSupportCallback callback) {
    question = callback;
    ask("check");
  }

  public void triggerModelDownload(Intent intent) { ask("download"); }
  public void triggerModelDownload(Intent intent, Executor executor, ModelDownloadListener listener) {
    download = listener;
    ask("download heard");
  }

  public void setRecognitionListener(RecognitionListener listener) { this.listener = listener; }
  public void startListening(Intent intent) { ask("start"); }
  public void stopListening() { ask("stop"); }
  public void cancel() { ask("cancel"); }
  public void destroy() { ask("destroy"); }
}
