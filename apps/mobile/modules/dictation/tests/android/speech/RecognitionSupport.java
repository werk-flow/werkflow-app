package android.speech;

import java.util.List;

// Only the three on-device inventories are available to the callback.
public record RecognitionSupport(
    List<String> getInstalledOnDeviceLanguages,
    List<String> getPendingOnDeviceLanguages,
    List<String> getSupportedOnDeviceLanguages) {}
