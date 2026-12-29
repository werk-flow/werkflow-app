package werkflow.dictation

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.annotation.RequiresApi
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

class DictationModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("WerkFlowDictation")

    AsyncFunction("germanModel") Coroutine { ->
      val context = appContext.reactContext ?: return@Coroutine "error"
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
        return@Coroutine "unsupported"
      }
      withContext(Dispatchers.Main) { germanModel(context) }
    }
  }
}

@RequiresApi(Build.VERSION_CODES.TIRAMISU)
private suspend fun germanModel(context: Context): String {
  if (!SpeechRecognizer.isOnDeviceRecognitionAvailable(context)) return "unsupported"
  val answer = CompletableDeferred<String>()
  val callback = GermanModelCallback(Handler(Looper.getMainLooper())) { answer.complete(it) }
  val recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
  try {
    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
      .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "de-DE")
      .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
    // A service may never answer. Release its binding even then, and on app teardown.
    return withTimeoutOrNull(5_000) {
      recognizer.checkRecognitionSupport(intent, context.mainExecutor, callback)
      answer.await()
    } ?: "error"
  } finally {
    callback.close()
    recognizer.destroy()
  }
}
