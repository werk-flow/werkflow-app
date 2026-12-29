import ExpoModulesCore
import UIKit

public final class SignaturePadModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WerkFlowSignaturePad")
    View(SignaturePadView.self) {
      Events("onInk")
      AsyncFunction("finish") { (view: SignaturePadView) in
        MainActor.assumeIsolated { view.finish() }
      }
    }
  }
}

class SignaturePadView: ExpoView {
  let onInk = EventDispatcher()
  private let paper = UIImageView()
  private let size = CGSize(width: 768, height: 384)
  private lazy var renderer: UIGraphicsImageRenderer = {
    let format = UIGraphicsImageRendererFormat()
    format.opaque = true
    format.scale = 1
    format.preferredRange = .standard
    return UIGraphicsImageRenderer(size: size, format: format)
  }()
  private var last: CGPoint?
  private var finished = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    paper.backgroundColor = .white
    addSubview(paper)
    isMultipleTouchEnabled = false
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if paper.bounds.size != bounds.size { last = nil }
    paper.frame = bounds
  }

  private func point(_ touch: UITouch) -> CGPoint {
    let p = touch.location(in: self)
    return CGPoint(
      x: min(max(p.x / bounds.width, 0), 1) * size.width,
      y: min(max(p.y / bounds.height, 0), 1) * size.height
    )
  }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
    guard !finished, !bounds.isEmpty, let touch = touches.first else { return }
    last = point(touch)
  }

  override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) {
    guard let start = last, let touch = touches.first, !bounds.isEmpty else { return }
    let end = point(touch)
    guard end != start else { return }
    // A fixed raster, even on a Retina screen. Never store a history of strokes.
    let previous = paper.image
    paper.image = renderer.image { output in
      let context = output.cgContext
      context.setFillColor(UIColor.white.cgColor)
      context.fill(CGRect(origin: .zero, size: size))
      previous?.draw(at: .zero)
      context.setStrokeColor(UIColor.black.cgColor)
      context.setLineWidth(5)
      context.setLineCap(.round)
      context.move(to: start)
      context.addLine(to: end)
      context.strokePath()
    }
    last = end
    if previous == nil { onInk([:]) }
  }

  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
    touchesMoved(touches, with: event)
    last = nil
  }

  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) {
    last = nil
  }

  func finish() -> Data? {
    guard last == nil, let png = paper.image?.pngData() else { return nil }
    finished = true
    return png
  }
}
