package android.speech;

import android.content.Intent;
import java.util.ArrayList;
import java.util.List;

// Records what the attempt asks of its recognizer. The constants are Android's.
public final class SpeechRecognizer {
  public static final String RESULTS_RECOGNITION = "results_recognition";
  public static final int ERROR_NETWORK_TIMEOUT = 1;
  public static final int ERROR_SPEECH_TIMEOUT = 6;
  public static final int ERROR_NO_MATCH = 7;
  public static final int ERROR_INSUFFICIENT_PERMISSIONS = 9;
  public static final int ERROR_LANGUAGE_NOT_SUPPORTED = 12;
  public static final int ERROR_LANGUAGE_UNAVAILABLE = 13;
  public static final int ERROR_CANNOT_CHECK_SUPPORT = 14;

  public final List<String> calls = new ArrayList<>();
  public RecognitionListener listener;

  public void setRecognitionListener(RecognitionListener listener) { this.listener = listener; }
  public void startListening(Intent intent) { calls.add("start"); }
  public void stopListening() { calls.add("stop"); }
  public void cancel() { calls.add("cancel"); }
  public void destroy() { calls.add("destroy"); }
}
