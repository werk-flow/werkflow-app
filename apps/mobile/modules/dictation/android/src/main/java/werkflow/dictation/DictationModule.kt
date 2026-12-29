package werkflow.dictation

import android.content.Context
import android.content.Intent
import android.os.Build
import android.speech.RecognitionSupport
import android.speech.RecognitionSupportCallback
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.annotation.RequiresApi
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.resume

class DictationModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("WerkFlowDictation")

    AsyncFunction("germanModel") Coroutine { ->
      val context = appContext.reactContext ?: return@Coroutine mapOf("kind" to "error")
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
        return@Coroutine mapOf("kind" to "unsupported")
      }
      withContext(Dispatchers.Main) { germanModel(context) }
    }
  }
}

@RequiresApi(Build.VERSION_CODES.TIRAMISU)
private suspend fun germanModel(context: Context): Map<String, Any> {
  if (!SpeechRecognizer.isOnDeviceRecognitionAvailable(context)) return mapOf("kind" to "unsupported")
  val recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
  try {
    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
      .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "de-DE")
      .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
    // A service may never answer. Release its binding even then, and on app teardown.
    return withTimeoutOrNull(5_000) {
      suspendCancellableCoroutine<Map<String, Any>> { result ->
        recognizer.checkRecognitionSupport(intent, context.mainExecutor, object : RecognitionSupportCallback {
          // Some services send both callbacks. Both run on main and only the first counts.
          override fun onSupportResult(support: RecognitionSupport) {
            if (!result.isActive) return
            // expo-speech-recognition merges download candidates with online languages.
            result.resume(mapOf(
              "kind" to "android",
              "installedOnDeviceLanguages" to support.installedOnDeviceLanguages,
              "pendingOnDeviceLanguages" to support.pendingOnDeviceLanguages,
              "supportedOnDeviceLanguages" to support.supportedOnDeviceLanguages
            ))
          }

          override fun onError(error: Int) {
            if (!result.isActive) return
            val kind = when (error) {
              SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED -> "unsupported"
              SpeechRecognizer.ERROR_CANNOT_CHECK_SUPPORT,
              SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE -> "indeterminate"
              else -> "error"
            }
            result.resume(mapOf("kind" to kind))
          }
        })
      }
    } ?: mapOf("kind" to "error")
  } finally {
    recognizer.destroy()
  }
}
