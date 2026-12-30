package werkflow.insertion

import android.view.View
import android.widget.EditText
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The rules are in FieldEdit.java. This only finds the field: React gives each mounted one its own tag. */
class TextInsertionModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("WerkFlowTextInsertion")

    AsyncFunction("note") { tag: Int ->
      field(tag)?.let { FieldEdit.note(it) }?.let { mapOf("text" to it.text, "start" to it.start, "end" to it.end) }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("insert") { tag: Int, text: String, start: Int, end: Int, limit: Int?, words: String ->
      field(tag)?.let { FieldEdit.insert(it, FieldEdit.Place(text, start, end), limit, words) } ?: "gone"
    }.runOnQueue(Queues.MAIN)
  }

  private fun field(tag: Int) = appContext.findView<View>(tag) as? EditText
}
