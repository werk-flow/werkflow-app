package werkflow.dictation

import android.Manifest
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.speech.ModelDownloadListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.annotation.RequiresApi
import expo.modules.interfaces.permissions.Permissions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** The rules are in Dictation.java and GermanModelCallback.java. This only connects them to the phone. */
class DictationModule : Module() {
  private val context get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val main = Handler(Looper.getMainLooper())

  // Only the recognizer that works on the device, never the general one, which may use the network.
  private val dictation by lazy {
    Dictation({
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) throw UnsupportedOperationException()
      SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
    }, { work -> main.post(work) }, germanSpeech()) { event -> sendEvent("onDictation", event) }
  }

  override fun definition() = ModuleDefinition {
    Name("WerkFlowDictation")
    Events("onDictation")

    AsyncFunction("state") Coroutine { ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return@Coroutine mapOf("model" to "unsupported")
      withContext(Dispatchers.Main) { germanModel(context) }
    }

    AsyncFunction("install") Coroutine { ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) throw InstallFailed("unsupported")
      withContext(Dispatchers.Main) { installGerman(context) }
    }

    AsyncFunction("permission") { promise: Promise ->
      Permissions.getPermissionsWithPermissionsManager(
        appContext.permissions, promise, Manifest.permission.RECORD_AUDIO
      )
    }

    AsyncFunction("askPermission") { promise: Promise ->
      Permissions.askForPermissionsWithPermissionsManager(
        appContext.permissions, promise, Manifest.permission.RECORD_AUDIO
      )
    }

    AsyncFunction("start") { attempt: Int -> dictation.start(attempt) }.runOnQueue(Queues.MAIN)
    AsyncFunction("finish") { attempt: Int -> dictation.finish(attempt) }.runOnQueue(Queues.MAIN)
    AsyncFunction("cancel") { attempt: Int -> dictation.cancel(attempt) }.runOnQueue(Queues.MAIN)

    // Android calls these two on the main thread. Posted, they would run behind an answer that opens the microphone.
    OnActivityEntersForeground { dictation.resume() }
    OnActivityEntersBackground { dictation.interrupt() }
    // This one may come from another thread, so it goes ahead of such an answer.
    OnDestroy { main.postAtFrontOfQueue { dictation.close() } }
  }
}

private class InstallFailed(reason: String) : CodedException("The German model was not installed: $reason")

private fun germanSpeech() = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
  .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "de-DE")
  .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
  .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
  .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
  // Sentences with punctuation, where the phone's service offers it (Android 13).
  .putExtra(RecognizerIntent.EXTRA_ENABLE_FORMATTING, RecognizerIntent.FORMATTING_OPTIMIZE_QUALITY)

@RequiresApi(Build.VERSION_CODES.TIRAMISU)
private suspend fun germanModel(context: Context): Map<String, String> {
  if (!SpeechRecognizer.isOnDeviceRecognitionAvailable(context)) return mapOf("model" to "unsupported")
  val recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
  try {
    return askForGerman(context, recognizer)
  } finally {
    recognizer.destroy()
  }
}

@RequiresApi(Build.VERSION_CODES.TIRAMISU)
private suspend fun askForGerman(context: Context, recognizer: SpeechRecognizer): Map<String, String> {
  val answer = CompletableDeferred<Map<String, String>>()
  val callback = GermanModelCallback(Handler(Looper.getMainLooper())) { answer.complete(it) }
  try {
    // A service may never answer. The app gives up after the same time (src/dictation/engine.ts).
    return withTimeoutOrNull(5_000) {
      recognizer.checkRecognitionSupport(germanSpeech(), context.mainExecutor, callback)
      answer.await()
    } ?: mapOf("model" to "error")
  } finally {
    callback.close()
  }
}

/** Returns once Android has the model, has scheduled it or never says more. Only a state check proves it. */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
private suspend fun installGerman(context: Context) {
  if (!SpeechRecognizer.isOnDeviceRecognitionAvailable(context)) throw InstallFailed("noRecognizer")
  val recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
  try {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      recognizer.triggerModelDownload(germanSpeech())
      // Android queues the request until its service is connected, and destroy() empties the queue.
      // It works in order, so an answer to a later question shows that the request went out.
      askForGerman(context, recognizer)
      return
    }
    val failure = CompletableDeferred<Int?>()
    recognizer.triggerModelDownload(germanSpeech(), context.mainExecutor, object : ModelDownloadListener {
      override fun onProgress(completedPercent: Int) {}
      override fun onSuccess() { failure.complete(null) }
      override fun onScheduled() { failure.complete(null) }
      override fun onError(error: Int) {
        // The service downloads, it only does not report on it.
        failure.complete(error.takeIf { it != SpeechRecognizer.ERROR_CANNOT_LISTEN_TO_DOWNLOAD_EVENTS })
      }
    })
    // The listener stays silent when the person declines. Do not hold the service for ever.
    withTimeoutOrNull(600_000) { failure.await() }?.let { throw InstallFailed(it.toString()) }
  } finally {
    recognizer.destroy()
  }
}
