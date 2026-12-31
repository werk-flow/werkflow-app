package werkflow.dictation;

import static android.speech.SpeechRecognizer.ERROR_CANNOT_CHECK_SUPPORT;
import static android.speech.SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS;
import static android.speech.SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED;
import static android.speech.SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE;

import android.os.Handler;
import android.speech.RecognitionSupport;
import java.util.ArrayList;
import java.util.List;

// Run by tests/check-android.sh.
public final class GermanModelCallbackTest {
  private static final List<String> OTHER = List.of("de", "de-AT", "de-CH", "de-DE-x-test", "en-DE");
  private static final List<String> GERMAN = List.of("en-US", "DE_de");
  private static final RecognitionSupport INSTALLED = new RecognitionSupport(List.of("de-DE"), OTHER, OTHER);

  private final Handler clock = new Handler();
  private final List<String> answers = new ArrayList<>();
  private final GermanModelCallback callback = new GermanModelCallback(
      clock,
      state -> answers.add(state.containsKey("reason") ? state.get("model") + " " + state.get("reason") : state.get("model")));

  private void expect(String... expected) {
    if (!answers.equals(List.of(expected)) || !clock.idle()) {
      throw new AssertionError("Expected " + List.of(expected) + " and no timer, got " + answers);
    }
  }

  public static void main(String[] args) {
    var errorFirst = new GermanModelCallbackTest();
    errorFirst.callback.onError(ERROR_CANNOT_CHECK_SUPPORT);
    errorFirst.callback.onSupportResult(INSTALLED);
    errorFirst.expect("installed");

    var resultFirst = new GermanModelCallbackTest();
    resultFirst.callback.onSupportResult(INSTALLED);
    resultFirst.callback.onError(ERROR_CANNOT_CHECK_SUPPORT);
    resultFirst.expect("installed");

    var alone = new GermanModelCallbackTest();
    alone.callback.onError(ERROR_CANNOT_CHECK_SUPPORT);
    alone.clock.expire();
    alone.callback.onSupportResult(INSTALLED);
    alone.expect("unclear checkRefused");

    var denied = new GermanModelCallbackTest();
    denied.callback.onError(ERROR_CANNOT_CHECK_SUPPORT);
    denied.callback.onError(ERROR_INSUFFICIENT_PERMISSIONS);
    denied.callback.onSupportResult(INSTALLED);
    denied.expect("error");

    var unsupported = new GermanModelCallbackTest();
    unsupported.callback.onError(ERROR_LANGUAGE_NOT_SUPPORTED);
    unsupported.callback.onSupportResult(INSTALLED);
    unsupported.expect("unsupported");

    var unavailable = new GermanModelCallbackTest();
    unavailable.callback.onError(ERROR_LANGUAGE_UNAVAILABLE);
    unavailable.expect("unclear languageUnavailable");

    var cancelled = new GermanModelCallbackTest();
    cancelled.callback.onError(ERROR_CANNOT_CHECK_SUPPORT);
    cancelled.callback.onError(ERROR_CANNOT_CHECK_SUPPORT);
    cancelled.callback.close();
    cancelled.callback.onSupportResult(INSTALLED);
    cancelled.expect();

    var pending = new GermanModelCallbackTest();
    pending.callback.onSupportResult(new RecognitionSupport(OTHER, GERMAN, GERMAN));
    pending.expect("downloading");
    var missing = new GermanModelCallbackTest();
    missing.callback.onSupportResult(new RecognitionSupport(OTHER, OTHER, GERMAN));
    missing.expect("missing");
    var unrelated = new GermanModelCallbackTest();
    unrelated.callback.onSupportResult(new RecognitionSupport(OTHER, OTHER, OTHER));
    unrelated.expect("unsupported");
  }
}
