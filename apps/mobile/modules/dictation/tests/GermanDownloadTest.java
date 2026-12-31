package werkflow.dictation;

import static android.speech.SpeechRecognizer.ERROR_CANNOT_LISTEN_TO_DOWNLOAD_EVENTS;
import static android.speech.SpeechRecognizer.ERROR_NETWORK_TIMEOUT;

import android.speech.ModelDownloadListener;
import android.speech.SpeechRecognizer;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

// Run by tests/check-android.sh.
public final class GermanDownloadTest {
  private static void expect(String rule, Consumer<ModelDownloadListener> service, String end, String... calls) {
    var phone = new SpeechRecognizer();
    var ends = new ArrayList<String>();
    GermanDownload.start(phone, null, null, error -> {
      ends.add(String.valueOf(error));
      phone.destroy();
    });
    phone.connect();
    service.accept(phone.download);
    if (!ends.equals(List.of(end)) || !phone.calls.equals(List.of(calls))) {
      throw new AssertionError(rule + ": ended with " + ends + " after " + phone.calls);
    }
  }

  public static void main(String[] args) {
    expect("A service that knows only the older request still gets it",
        service -> service.onError(ERROR_CANNOT_LISTEN_TO_DOWNLOAD_EVENTS), "null", "download heard", "download", "destroy");
    expect("A failed download is not asked for again",
        service -> service.onError(ERROR_NETWORK_TIMEOUT), "1", "download heard", "destroy");
    expect("A scheduled download is enough", ModelDownloadListener::onScheduled, "null", "download heard", "destroy");
    expect("A finished download ends it", service -> {
      service.onProgress(50);
      service.onSuccess();
    }, "null", "download heard", "destroy");
  }
}
