import AppKit
import SwiftTerm

/// One tab: its panes, and which of them has the keyboard.
@MainActor
final class Tab {
    var root: Pane
    var focused: TerminalSession
    var zoomed = false
    let pill = TabPill(frame: .zero)

    init(_ session: TerminalSession) {
        root = .leaf(session)
        focused = session
    }
}

/// A window with its tabs in a tall title bar.
@MainActor
final class TerminalWindowController: NSWindowController, NSWindowDelegate {
    /// The drop-down terminal: no title bar or tabs.
    let quick: Bool
    private let root = RootView()
    private var tabs: [Tab] = []
    private var current = 0
    private let plus = NSButton(title: "+", target: nil, action: nil)
    private var dividers: [DividerView] = []
    private var focusWatch: NSKeyValueObservation?
    private var timer: Timer?
    var onClose: (() -> Void)?

    private var tab: Tab? { tabs.indices.contains(current) ? tabs[current] : nil }
    var session: TerminalSession? { tab?.focused }
    var tabCount: Int { tabs.count }
    var paneCount: Int { tab?.root.sessions.count ?? 0 }
    var sessionCount: Int { tabs.reduce(0) { $0 + $1.root.sessions.count } }

    private(set) var palette: PaletteView?

    /// The profile new tabs open, which is the login shell unless another is chosen.
    private static var defaultProfile: Profile {
        let preferences = Preferences.shared
        return preferences.profiles.first { $0.name == preferences.defaultProfile } ?? Profiles.loginShell
    }

    init(directory: String? = nil, quick: Bool = false, profile: Profile? = nil) {
        self.quick = quick
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 900, height: 560),
                              styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                              backing: .buffered, defer: false)
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.title = "Glassine"
        window.isOpaque = false
        window.tabbingMode = .disallowed
        window.isReleasedWhenClosed = false
        super.init(window: window)
        window.delegate = self
        window.contentView = root
        plus.isBordered = false
        plus.font = .systemFont(ofSize: 20, weight: .light)
        plus.target = self
        plus.action = #selector(newTab(_:))
        root.addSubview(plus)
        if quick {
            root.titleBar = Metrics.margin
            plus.isHidden = true
            window.level = .floating
            window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
            for type: NSWindow.ButtonType in [.closeButton, .miniaturizeButton, .zoomButton] {
                window.standardWindowButton(type)?.isHidden = true
            }
        }
        let first = makeSession(profile ?? Self.defaultProfile)
        tabs = [Tab(first)]
        tabs[0].pill.isHidden = quick
        wire(tabs[0])
        window.setContentSize(contentSize(for: first))
        window.center()
        layoutViews()
        first.start(in: directory)
        useMetal(first)
        window.makeFirstResponder(first.view)
        applyPreferences()
        focusWatch = window.observe(\.firstResponder) { [weak self] _, _ in
            MainActor.assumeIsolated { self?.focusChanged() }
        }
        NotificationCenter.default.addObserver(self, selector: #selector(preferencesChanged), name: .preferencesChanged, object: nil)
        // Keeps the directory shown in tab titles current for shells that do not report it.
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.updateTitles() } }
    }
    required init?(coder: NSCoder) { fatalError() }

    /// The content size that gives the terminal the configured columns and rows.
    private func contentSize(for session: TerminalSession) -> NSSize {
        let cells = session.view.getOptimalFrameSize().size
        return NSSize(width: ceil(cells.width) + Metrics.padding.left + Metrics.padding.right + 2 * Metrics.margin,
                      height: ceil(cells.height) + Metrics.padding.top + Metrics.padding.bottom + Metrics.titleBar + Metrics.margin)
    }

    private func makeSession(_ profile: Profile) -> TerminalSession {
        let session = TerminalSession(profile)
        session.onTitleChange = { [weak self] in self?.updateTitles() }
        session.onExit = { [weak self, weak session] in
            guard let self, let session else { return }
            self.close(session)
        }
        root.addSubview(session.view)
        return session
    }

    private func wire(_ tab: Tab) {
        tab.pill.onSelect = { [weak self, weak tab] in
            guard let self, let index = self.tabs.firstIndex(where: { $0 === tab }) else { return }
            self.select(index)
        }
        tab.pill.onClose = { [weak self, weak tab] in
            guard let self, let tab else { return }
            self.close(tab)
        }
        root.addSubview(tab.pill)
    }

    private func useMetal(_ session: TerminalSession) {
        do { try session.view.setUseMetal(true) } catch { NSLog("Metal is unavailable, drawing with CoreGraphics: \(error)") }
    }

    @objc func newTab(_ sender: Any?) { openTab(Self.defaultProfile) }

    func openTab(_ profile: Profile) {
        // The drop-down terminal has nowhere to show tabs.
        guard !quick else { return }
        let directory = session?.directory
        let added = makeSession(profile)
        let tab = Tab(added)
        tabs.append(tab)
        wire(tab)
        current = tabs.count - 1
        layoutViews()
        added.start(in: directory)
        useMetal(added)
        select(current)
    }

    /// Divides the focused pane; the new shell starts in the same folder.
    func split(sideBySide: Bool, profile: Profile? = nil) {
        guard let tab else { return }
        let size = tab.focused.view.frame.size
        guard sideBySide ? size.width > 240 : size.height > 120 else { NSSound.beep(); return }
        let directory = tab.focused.directory
        // A plain split is another of the same, so splitting an SSH pane reaches the same host.
        let added = makeSession(profile ?? tab.focused.profile)
        tab.zoomed = false
        tab.root = tab.root.dividing(tab.focused, with: added, sideBySide: sideBySide)
        tab.focused = added
        layoutViews()
        added.start(in: directory)
        useMetal(added)
        window?.makeFirstResponder(added.view)
        updateTitles()
    }

    func focus(_ direction: Direction) {
        guard let tab else { return }
        var panes: [(TerminalSession, NSRect)] = [], lines: [(Pane.Split, NSRect)] = []
        tab.root.layout(in: root.panel, panes: &panes, dividers: &lines)
        guard let from = panes.first(where: { $0.0 === tab.focused })?.1,
              let next = direction.neighbour(of: from, in: panes) else { return }
        tab.focused = next
        layoutViews()
        window?.makeFirstResponder(next.view)
    }

    /// Lets the focused pane fill the tab, and back.
    func toggleZoom() {
        guard let tab, tab.root.sessions.count > 1 else { return }
        tab.zoomed.toggle()
        layoutViews()
    }

    private func focusChanged() {
        guard let tab, let responder = window?.firstResponder as? NSView,
              let found = tab.root.sessions.first(where: { responder === $0.view || responder.isDescendant(of: $0.view) }),
              found !== tab.focused else { return }
        tab.focused = found
        layoutViews()
        updateTitles()
    }

    func togglePalette(_ commands: [Command]) {
        if palette != nil { return closePalette() }
        let view = PaletteView(commands: commands)
        view.onClose = { [weak self] in self?.closePalette() }
        palette = view
        root.addSubview(view)
        layoutViews()
        view.focus()
    }

    func closePalette() {
        palette?.removeFromSuperview()
        palette = nil
        if let session { window?.makeFirstResponder(session.view) }
    }

    func select(_ index: Int) {
        guard tabs.indices.contains(index) else { return }
        current = index
        layoutViews()
        window?.makeFirstResponder(tabs[index].focused.view)
        updateTitles()
    }

    func selectNext(_ step: Int) {
        guard !tabs.isEmpty else { return }
        select((current + step + tabs.count) % tabs.count)
    }

    func closeFocusedPane() {
        if let session { close(session) }
    }

    private func discard(_ session: TerminalSession) {
        session.onExit = nil
        session.view.terminate()
        session.view.removeFromSuperview()
    }

    private func close(_ session: TerminalSession) {
        guard let tab = tabs.first(where: { $0.root.sessions.contains { $0 === session } }) else { return }
        guard let rest = tab.root.removing(session) else { return close(tab) }
        discard(session)
        tab.root = rest
        tab.zoomed = false
        if tab.focused === session { tab.focused = rest.sessions[0] }
        select(current)
    }

    private func close(_ tab: Tab) {
        guard let index = tabs.firstIndex(where: { $0 === tab }) else { return }
        tabs.remove(at: index)
        tab.root.sessions.forEach(discard)
        tab.pill.removeFromSuperview()
        if tabs.isEmpty {
            window?.close()
            return
        }
        if index < current || current >= tabs.count { current -= 1 }
        select(current)
    }

    private func updateTitles() {
        for tab in tabs { tab.pill.title = tab.focused.title }
        window?.title = session?.title ?? "Glassine"
    }

    private func layoutViews() {
        guard let window, let tab else { return }
        for (i, other) in tabs.enumerated() {
            other.pill.isActive = i == current
            if i != current { other.root.sessions.forEach { $0.view.isHidden = true } }
        }
        var panes: [(TerminalSession, NSRect)] = [], lines: [(Pane.Split, NSRect)] = []
        if tab.zoomed {
            panes = [(tab.focused, root.panel)]
            tab.root.sessions.forEach { $0.view.isHidden = $0 !== tab.focused }
        } else {
            tab.root.layout(in: root.panel, panes: &panes, dividers: &lines)
        }
        for (session, rect) in panes {
            let padding = Metrics.padding
            let frame = NSRect(x: rect.minX + padding.left, y: rect.minY + padding.top,
                               width: max(0, rect.width - padding.left - padding.right),
                               height: max(0, rect.height - padding.top - padding.bottom))
            if session.view.frame != frame { session.view.frame = frame }
            session.view.isHidden = false
            // Panes without the keyboard are dimmed.
            session.view.alphaValue = panes.count > 1 && session !== tab.focused ? 0.6 : 1
        }
        layoutDividers(lines)
        let fullScreen = window.styleMask.contains(.fullScreen)
        let left: CGFloat = fullScreen ? 28 : 92
        let width = min(240, max(60, (root.bounds.width - left - 58) / CGFloat(max(1, tabs.count))))
        for (i, tab) in tabs.enumerated() {
            tab.pill.frame = NSRect(x: left + CGFloat(i) * width, y: Metrics.tabTop,
                                    width: width, height: Metrics.titleBar - Metrics.tabTop)
        }
        plus.frame = NSRect(x: left + CGFloat(tabs.count) * width + 8, y: 12, width: 28, height: 28)
        root.activeTab = quick ? nil : tab.pill.frame
        if let palette {
            let width = min(520, root.bounds.width - 40)
            palette.frame = NSRect(x: ((root.bounds.width - width) / 2).rounded(), y: root.titleBar + 8,
                                   width: width, height: min(360, root.bounds.height - root.titleBar - 20))
        }
        if !quick { placeWindowButtons() }
        root.needsDisplay = true
    }

    /// Kept while the same splits are on screen, so that a drag is not cut off by its own relayout.
    private var dividerKey: [String] = []

    private func layoutDividers(_ lines: [(Pane.Split, NSRect)]) {
        let key = lines.map { "\(ObjectIdentifier($0.0).hashValue) \($0.1)" }
        guard key != dividerKey else {
            for (view, line) in zip(dividers, lines) {
                let (split, area) = line
                view.frame.origin = split.sideBySide
                    ? NSPoint(x: area.minX + (area.width * split.ratio).rounded() - 3, y: area.minY)
                    : NSPoint(x: area.minX, y: area.minY + (area.height * split.ratio).rounded() - 3)
            }
            return
        }
        dividerKey = key
        dividers.forEach { $0.removeFromSuperview() }
        dividers = lines.map { split, area in
            let view = DividerView(split: split, area: area)
            view.onDrag = { [weak self] in self?.layoutViews() }
            root.addSubview(view)
            return view
        }
    }

    /// Lines the close, minimise and zoom buttons up with the text of the tabs.
    private func placeWindowButtons() {
        guard let window, !window.styleMask.contains(.fullScreen) else { return }
        let types: [NSWindow.ButtonType] = [.closeButton, .miniaturizeButton, .zoomButton]
        for (i, type) in types.enumerated() {
            guard let button = window.standardWindowButton(type), let bar = button.superview else { continue }
            button.setFrameOrigin(NSPoint(x: 16 + CGFloat(i) * 20,
                                          y: bar.bounds.height - (Metrics.tabTop + Metrics.titleBar) / 2 - button.frame.height / 2))
        }
    }

    @objc private func preferencesChanged() {
        tabs.forEach { $0.root.sessions.forEach { $0.apply() } }
        applyPreferences()
        layoutViews()
    }

    private func applyPreferences() {
        guard let window else { return }
        let preferences = Preferences.shared
        window.appearance = NSAppearance(named: preferences.theme.isLight ? .aqua : .darkAqua)
        // An all but invisible colour, so that the blur follows the window's rounded corners.
        window.backgroundColor = NSColor(white: 1, alpha: 0.001)
        WindowBlur.set(window, radius: preferences.blur ? 30 : 0)
        plus.contentTintColor = NSColor(hex: preferences.theme.foreground)
        select(current)
        root.needsDisplay = true
        tabs.forEach { $0.pill.recolour() }
        dividers.forEach { $0.needsDisplay = true }
        window.invalidateShadow()
    }

    func windowDidResize(_ notification: Notification) { layoutViews() }
    func windowDidExitFullScreen(_ notification: Notification) { layoutViews() }
    func windowDidEnterFullScreen(_ notification: Notification) { layoutViews() }
    func windowDidBecomeKey(_ notification: Notification) {
        placeWindowButtons()
        // A window that has never been on screen may not take the blur yet.
        if let window { WindowBlur.set(window, radius: Preferences.shared.blur ? 30 : 0) }
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        // The drop-down terminal only hides, so its shells live on.
        if quick { sender.orderOut(nil); return false }
        guard sessionCount > 1 else { return true }
        let alert = NSAlert()
        alert.messageText = "Close \(sessionCount) terminal sessions?"
        alert.addButton(withTitle: "Close")
        alert.addButton(withTitle: "Cancel")
        return alert.runModal() == .alertFirstButtonReturn
    }

    func windowWillClose(_ notification: Notification) {
        timer?.invalidate()
        tabs.flatMap { $0.root.sessions }.forEach(discard)
        tabs = []
        onClose?()
    }
}
