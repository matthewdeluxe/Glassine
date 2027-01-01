import AppKit

enum Metrics {
    static let titleBar: CGFloat = 44
    static let margin: CGFloat = 6
    static let radius: CGFloat = 10
    static let padding = NSEdgeInsets(top: 4, left: 8, bottom: 2, right: 2)
}

/// The window's background: a frame around a rounded terminal panel. The two are painted side by side,
/// never stacked, so that the transparency is the same everywhere.
@MainActor
final class RootView: NSView {
    override var isFlipped: Bool { true }

    var panel: NSRect {
        NSRect(x: Metrics.margin, y: Metrics.titleBar,
               width: bounds.width - 2 * Metrics.margin, height: bounds.height - Metrics.titleBar - Metrics.margin)
    }

    override func draw(_ dirtyRect: NSRect) {
        let theme = Preferences.shared.theme
        let alpha = CGFloat(Preferences.shared.opacity)
        NSColor(hex: theme.background, alpha: alpha).setFill()
        NSBezierPath(roundedRect: panel, xRadius: Metrics.radius, yRadius: Metrics.radius).fill()
        let frame = NSBezierPath(rect: bounds)
        frame.appendRoundedRect(panel, xRadius: Metrics.radius, yRadius: Metrics.radius)
        frame.windingRule = .evenOdd
        // The background, a little toward the text colour.
        let mixed = NSColor(hex: theme.background).blended(withFraction: 0.13, of: NSColor(hex: theme.foreground))!
        mixed.withAlphaComponent(alpha).setFill()
        frame.fill()
    }

    override func mouseDown(with event: NSEvent) {
        guard convert(event.locationInWindow, from: nil).y < Metrics.titleBar else { return }
        if event.clickCount == 2 { window?.performZoom(nil) } else { window?.performDrag(with: event) }
    }
}

/// A tab in the title bar, drawn as a pill.
final class TabPill: NSView {
    var title = "" { didSet { label.stringValue = title; toolTip = title } }
    var isActive = false { didSet { needsDisplay = true } }
    var onSelect: (() -> Void)?
    var onClose: (() -> Void)?

    private let label = NSTextField(labelWithString: "")
    private let badge = NSTextField(labelWithString: ">_")
    private let close = NSButton(title: "✕", target: nil, action: nil)

    override var isFlipped: Bool { true }
    override var mouseDownCanMoveWindow: Bool { false }

    override init(frame: NSRect) {
        super.init(frame: frame)
        label.lineBreakMode = .byTruncatingTail
        label.font = .systemFont(ofSize: 13)
        badge.font = NSFont(name: "JetBrainsMonoNFM-Bold", size: 10)
        badge.textColor = .white
        badge.alignment = .center
        badge.wantsLayer = true
        badge.layer?.backgroundColor = NSColor(white: 0, alpha: 0.4).cgColor
        badge.layer?.cornerRadius = 5
        close.isBordered = false
        close.target = self
        close.action = #selector(closeClicked)
        close.isHidden = true
        [badge, label, close].forEach(addSubview)
    }
    required init?(coder: NSCoder) { fatalError() }

    override func layout() {
        super.layout()
        badge.frame = NSRect(x: 8, y: 7, width: 22, height: 16)
        label.frame = NSRect(x: 38, y: 7, width: max(0, bounds.width - 66), height: 17)
        close.frame = NSRect(x: bounds.width - 26, y: 5, width: 20, height: 20)
    }

    override func draw(_ dirtyRect: NSRect) {
        label.textColor = NSColor(hex: Preferences.shared.theme.foreground, alpha: isActive ? 1 : 0.6)
        guard isActive else { return }
        let path = NSBezierPath(roundedRect: bounds.insetBy(dx: 0.5, dy: 0.5), xRadius: 14.5, yRadius: 14.5)
        NSColor(white: 0.5, alpha: 0.28).setFill()
        path.fill()
        NSColor(white: 0.5, alpha: 0.4).setStroke()
        path.stroke()
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited, .activeInKeyWindow], owner: self))
    }
    override func mouseEntered(with event: NSEvent) { close.isHidden = false }
    override func mouseExited(with event: NSEvent) { close.isHidden = true }
    override func mouseDown(with event: NSEvent) { onSelect?() }
    override func otherMouseUp(with event: NSEvent) { if event.buttonNumber == 2 { onClose?() } }
    @objc private func closeClicked() { onClose?() }
}
