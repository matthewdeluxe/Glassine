import AppKit

/// How the panes of one tab share its space.
indirect enum Pane {
    case leaf(TerminalSession)
    case split(Split)

    /// A class, so that dragging a divider can change the ratio in place.
    final class Split {
        /// True when the panes are side by side.
        let sideBySide: Bool
        var ratio: CGFloat = 0.5
        var first, second: Pane

        init(sideBySide: Bool, first: Pane, second: Pane) {
            self.sideBySide = sideBySide
            self.first = first
            self.second = second
        }
    }

    var sessions: [TerminalSession] {
        switch self {
        case .leaf(let session): return [session]
        case .split(let split): return split.first.sessions + split.second.sessions
        }
    }

    /// Divides the space of `target` between it and `added`.
    func dividing(_ target: TerminalSession, with added: TerminalSession, sideBySide: Bool) -> Pane {
        switch self {
        case .leaf(let session):
            return session === target ? .split(Split(sideBySide: sideBySide, first: self, second: .leaf(added))) : self
        case .split(let split):
            split.first = split.first.dividing(target, with: added, sideBySide: sideBySide)
            split.second = split.second.dividing(target, with: added, sideBySide: sideBySide)
            return self
        }
    }

    /// What is left without `target`; its neighbour takes the space.
    func removing(_ target: TerminalSession) -> Pane? {
        switch self {
        case .leaf(let session):
            return session === target ? nil : self
        case .split(let split):
            guard let first = split.first.removing(target) else { return split.second }
            guard let second = split.second.removing(target) else { return split.first }
            split.first = first
            split.second = second
            return self
        }
    }

    func layout(in area: NSRect, panes: inout [(TerminalSession, NSRect)], dividers: inout [(Split, NSRect)]) {
        switch self {
        case .leaf(let session):
            panes.append((session, area))
        case .split(let split):
            var a = area, b = area
            if split.sideBySide {
                a.size.width = (area.width * split.ratio).rounded()
                b.origin.x += a.width
                b.size.width -= a.width
            } else {
                a.size.height = (area.height * split.ratio).rounded()
                b.origin.y += a.height
                b.size.height -= a.height
            }
            split.first.layout(in: a, panes: &panes, dividers: &dividers)
            split.second.layout(in: b, panes: &panes, dividers: &dividers)
            dividers.append((split, area))
        }
    }
}

enum Direction {
    case left, right, up, down

    /// The pane next to `from` on this side, in flipped coordinates.
    func neighbour(of from: NSRect, in panes: [(TerminalSession, NSRect)]) -> TerminalSession? {
        var best: (TerminalSession, CGFloat)?
        for (session, rect) in panes where rect != from {
            let gap: CGFloat
            switch self {
            case .left: gap = from.minX - rect.maxX
            case .right: gap = rect.minX - from.maxX
            case .up: gap = from.minY - rect.maxY
            case .down: gap = rect.minY - from.maxY
            }
            let overlap = self == .left || self == .right
                ? min(from.maxY, rect.maxY) - max(from.minY, rect.minY)
                : min(from.maxX, rect.maxX) - max(from.minX, rect.minX)
            guard gap > -1, overlap > 0 else { continue }
            let score = gap * 10 - overlap
            if best == nil || score < best!.1 { best = (session, score) }
        }
        return best?.0
    }
}

/// The line between two panes, which can be dragged.
final class DividerView: NSView {
    private let split: Pane.Split
    private let area: NSRect
    var onDrag: (() -> Void)?

    override var isFlipped: Bool { true }
    override var mouseDownCanMoveWindow: Bool { false }

    init(split: Pane.Split, area: NSRect) {
        self.split = split
        self.area = area
        super.init(frame: .zero)
        place()
    }
    required init?(coder: NSCoder) { fatalError() }

    private func place() {
        frame = split.sideBySide
            ? NSRect(x: area.minX + (area.width * split.ratio).rounded() - 3, y: area.minY, width: 7, height: area.height)
            : NSRect(x: area.minX, y: area.minY + (area.height * split.ratio).rounded() - 3, width: area.width, height: 7)
    }

    override func draw(_ dirtyRect: NSRect) {
        NSColor(hex: Preferences.shared.theme.foreground, alpha: 0.14).setFill()
        (split.sideBySide ? NSRect(x: 3, y: 0, width: 1, height: bounds.height)
                          : NSRect(x: 0, y: 3, width: bounds.width, height: 1)).fill()
    }

    override func resetCursorRects() {
        addCursorRect(bounds, cursor: split.sideBySide ? .resizeLeftRight : .resizeUpDown)
    }

    override func mouseDown(with event: NSEvent) {}

    override func mouseDragged(with event: NSEvent) {
        guard let superview else { return }
        let point = superview.convert(event.locationInWindow, from: nil)
        let ratio = split.sideBySide ? (point.x - area.minX) / area.width : (point.y - area.minY) / area.height
        split.ratio = min(0.85, max(0.15, ratio))
        onDrag?()
    }
}
