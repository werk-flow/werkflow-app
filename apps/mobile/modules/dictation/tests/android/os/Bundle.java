package android.os;

import java.util.ArrayList;
import java.util.List;

// The words of one recognition event. The SDK's own class only throws on the host.
public final class Bundle {
  private final ArrayList<String> words;

  public Bundle(String... words) { this.words = new ArrayList<>(List.of(words)); }

  public ArrayList<String> getStringArrayList(String key) {
    return key.equals("results_recognition") ? words : null;
  }
}
