import AppKit

enum Metrics {
    static let titleBar: CGFloat = 44
    static let margin: CGFloat = 6
    static let radius: CGFloat = 10
    static let tabTop: CGFloat = 8
    /// The curve where the active tab runs into the panel.
    static let flare: CGFloat = 8
    /// The gold of the icon.
    static let accent = NSColor(hex: 0xe0ad52)
    static let padding = NSEdgeInsets(top: 4, left: 8, bottom: 2, right: 2)
}

/// The window's background: a frame around the terminal panel. The active tab and the panel are one sheet.
/// Sheet and frame are painted side by side, never stacked, so that the transparency is the same everywhere.
@MainActor
final class RootView: NSView {
    override var isFlipped: Bool { true }

    var activeTab: NSRect? { didSet { needsDisplay = true } }
    /// The drop-down terminal has no title bar.
    var titleBar = Metrics.titleBar

    var panel: NSRect {
        NSRect(x: Metrics.margin, y: titleBar,
               width: bounds.width - 2 * Metrics.margin, height: bounds.height - titleBar - Metrics.margin)
    }

    private var sheet: NSBezierPath {
        let panel = self.panel, radius = Metrics.radius
        guard let tab = activeTab else { return NSBezierPath(roundedRect: panel, xRadius: radius, yRadius: radius) }
        let path = NSBezierPath()
        func turn(_ corner: (CGFloat, CGFloat), _ next: (CGFloat, CGFloat), _ radius: CGFloat) {
            path.appendArc(from: NSPoint(x: corner.0, y: corner.1), to: NSPoint(x: next.0, y: next.1), radius: radius)
        }
        path.move(to: NSPoint(x: panel.minX + radius, y: panel.minY))
        turn((tab.minX, panel.minY), (tab.minX, tab.minY), Metrics.flare)
        turn((tab.minX, tab.minY), (tab.maxX, tab.minY), radius)
        turn((tab.maxX, tab.minY), (tab.maxX, panel.minY), radius)
        turn((tab.maxX, panel.minY), (panel.maxX, panel.minY), Metrics.flare)
        turn((panel.maxX, panel.minY), (panel.maxX, panel.maxY), radius)
        turn((panel.maxX, panel.maxY), (panel.minX, panel.maxY), radius)
        turn((panel.minX, panel.maxY), (panel.minX, panel.minY), radius)
        turn((panel.minX, panel.minY), (panel.maxX, panel.minY), radius)
        path.close()
        return path
    }

    override func draw(_ dirtyRect: NSRect) {
        let theme = Preferences.shared.theme
        let alpha = CGFloat(Preferences.shared.opacity)
        let sheet = self.sheet
        NSColor(hex: theme.background, alpha: alpha).setFill()
        sheet.fill()
        let frame = NSBezierPath(rect: bounds)
        frame.append(sheet)
        frame.windingRule = .evenOdd
        // The background, darkened, so that the title bar sits behind the sheet.
        let darker = NSColor(hex: theme.background).blended(withFraction: theme.isLight ? 0.1 : 0.45, of: NSColor(hex: 0))!
        darker.withAlphaComponent(alpha).setFill()
        frame.fill()
        if let tab = activeTab {
            Metrics.accent.setFill()
            NSBezierPath(roundedRect: NSRect(x: tab.minX + 14, y: tab.minY, width: tab.width - 28, height: 2),
                         xRadius: 1, yRadius: 1).fill()
        }
    }

    override func mouseDown(with event: NSEvent) {
        guard convert(event.locationInWindow, from: nil).y < titleBar else { return }
        if event.clickCount == 2 { window?.performZoom(nil) } else { window?.performDrag(with: event) }
    }
}

/// A tab in the title bar: plain text, with the sheet behind it when active (drawn by RootView).
final class TabPill: NSView {
    var title = "" { didSet { label.stringValue = title; toolTip = title } }
    var isActive = false { didSet { recolour() } }
    var onSelect: (() -> Void)?
    var onClose: (() -> Void)?

    private let label = NSTextField(labelWithString: "")
    private let chevron = NSTextField(labelWithString: "❯")
    private let close = NSButton(title: "✕", target: nil, action: nil)

    override var isFlipped: Bool { true }
    override var mouseDownCanMoveWindow: Bool { false }

    override init(frame: NSRect) {
        super.init(frame: frame)
        label.lineBreakMode = .byTruncatingTail
        label.font = .systemFont(ofSize: 13)
        chevron.font = NSFont(name: "JetBrainsMonoNFM-Bold", size: 12)
        close.isBordered = false
        close.target = self
        close.action = #selector(closeClicked)
        close.isHidden = true
        [chevron, label, close].forEach(addSubview)
    }
    required init?(coder: NSCoder) { fatalError() }

    override func layout() {
        super.layout()
        chevron.frame = NSRect(x: 14, y: 10, width: 14, height: 17)
        label.frame = NSRect(x: 32, y: 10, width: max(0, bounds.width - 60), height: 17)
        close.frame = NSRect(x: bounds.width - 27, y: 8, width: 20, height: 20)
    }

    func recolour() {
        let foreground = NSColor(hex: Preferences.shared.theme.foreground)
        label.textColor = foreground.withAlphaComponent(isActive ? 1 : 0.55)
        chevron.textColor = isActive ? Metrics.accent : foreground.withAlphaComponent(0.35)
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
