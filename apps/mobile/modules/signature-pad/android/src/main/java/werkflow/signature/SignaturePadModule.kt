package werkflow.signature

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.os.Build
import android.view.MotionEvent
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.ByteArrayOutputStream

class SignaturePadModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("WerkFlowSignaturePad")
    View(SignaturePadView::class) {
      Events("onInk")
      AsyncFunction("finish") { view: SignaturePadView -> view.finish() }
    }
  }
}

class SignaturePadView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onInk by EventDispatcher()
  // Only the pixels survive a stroke. Changing the layout never resamples the original.
  private val paper = Bitmap.createBitmap(768, 384, Bitmap.Config.ARGB_8888)
  private val drawing = Canvas(paper)
  private val pen = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = Color.BLACK
    strokeWidth = 5f
    strokeCap = Paint.Cap.ROUND
  }
  private val frame = Rect()
  private var finger = -1
  private var lastX = 0f
  private var lastY = 0f
  private var ink = false
  private var finished = false

  init {
    paper.eraseColor(Color.WHITE)
    setWillNotDraw(false)
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    finger = -1
    frame.set(0, 0, w, h)
    if (Build.VERSION.SDK_INT >= 29) systemGestureExclusionRects = listOf(Rect(frame))
  }

  override fun onDraw(canvas: Canvas) {
    canvas.drawBitmap(paper, null, frame, null)
  }

  override fun onTouchEvent(event: MotionEvent): Boolean {
    if (finished || width == 0 || height == 0) return false
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        parent?.requestDisallowInterceptTouchEvent(true)
        finger = event.getPointerId(0)
        lastX = event.x * paper.width / width
        lastY = event.y * paper.height / height
      }
      MotionEvent.ACTION_MOVE -> {
        val i = event.findPointerIndex(finger)
        if (i < 0) return true
        for (sample in 0 until event.historySize) {
          line(event.getHistoricalX(i, sample), event.getHistoricalY(i, sample))
        }
        line(event.getX(i), event.getY(i))
      }
      MotionEvent.ACTION_CANCEL -> finger = -1
      MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP -> {
        val i = event.actionIndex
        if (event.getPointerId(i) == finger) {
          line(event.getX(i), event.getY(i))
          finger = -1
        }
      }
    }
    return true
  }

  private fun line(x: Float, y: Float) {
    val nextX = (x * paper.width / width).coerceIn(0f, paper.width.toFloat())
    val nextY = (y * paper.height / height).coerceIn(0f, paper.height.toFloat())
    if (nextX == lastX && nextY == lastY) return
    drawing.drawLine(lastX, lastY, nextX, nextY, pen)
    lastX = nextX
    lastY = nextY
    invalidate()
    if (!ink) {
      ink = true
      onInk(emptyMap())
    }
  }

  fun finish(): ByteArray? {
    if (!ink || finger != -1) return null
    val bytes = ByteArrayOutputStream()
    if (!paper.compress(Bitmap.CompressFormat.PNG, 100, bytes)) return null
    finished = true
    return bytes.toByteArray()
  }
}
