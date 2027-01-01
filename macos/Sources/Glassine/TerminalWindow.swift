import AppKit
import SwiftTerm

/// A window with its tabs in a tall title bar.
@MainActor
final class TerminalWindowController: NSWindowController, NSWindowDelegate {
    private let root = RootView()
    private var tabs: [(session: TerminalSession, pill: TabPill)] = []
    private var current = 0
    private let plus = NSButton(title: "+", target: nil, action: nil)
    private var timer: Timer?
    var onClose: (() -> Void)?

    var session: TerminalSession? { tabs.indices.contains(current) ? tabs[current].session : nil }
    var tabCount: Int { tabs.count }

    init(directory: String? = nil) {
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
        let first = addTab(directory: directory)
        window.setContentSize(contentSize(for: first))
        window.center()
        layoutViews()
        first.start(in: directory)
        useMetal(first)
        window.makeFirstResponder(first.view)
        applyPreferences()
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

    @discardableResult
    private func addTab(directory: String?) -> TerminalSession {
        let session = TerminalSession()
        let pill = TabPill(frame: .zero)
        session.onTitleChange = { [weak self] in self?.updateTitles() }
        session.onExit = { [weak self, weak session] in
            guard let self, let session, let index = self.tabs.firstIndex(where: { $0.session === session }) else { return }
            self.closeTab(at: index)
        }
        pill.onSelect = { [weak self, weak session] in
            guard let self, let index = self.tabs.firstIndex(where: { $0.session === session }) else { return }
            self.select(index)
        }
        pill.onClose = { [weak self, weak session] in
            guard let self, let index = self.tabs.firstIndex(where: { $0.session === session }) else { return }
            self.closeTab(at: index)
        }
        tabs.append((session, pill))
        current = tabs.count - 1
        root.addSubview(session.view)
        root.addSubview(pill)
        return session
    }

    private func useMetal(_ session: TerminalSession) {
        do { try session.view.setUseMetal(true) } catch { NSLog("Metal is unavailable, drawing with CoreGraphics: \(error)") }
    }

    @objc func newTab(_ sender: Any?) {
        let directory = session?.directory
        let added = addTab(directory: directory)
        layoutViews()
        added.start(in: directory)
        useMetal(added)
        select(current)
    }

    func select(_ index: Int) {
        guard tabs.indices.contains(index) else { return }
        current = index
        for (i, tab) in tabs.enumerated() {
            tab.session.view.isHidden = i != index
            tab.pill.isActive = i == index
        }
        window?.makeFirstResponder(tabs[index].session.view)
        root.activeTab = tabs[index].pill.frame
        updateTitles()
    }

    func selectNext(_ step: Int) {
        guard !tabs.isEmpty else { return }
        select((current + step + tabs.count) % tabs.count)
    }

    func closeCurrentTab() { closeTab(at: current) }

    private func closeTab(at index: Int) {
        guard tabs.indices.contains(index) else { return }
        let tab = tabs.remove(at: index)
        tab.session.onExit = nil
        tab.session.view.terminate()
        tab.session.view.removeFromSuperview()
        tab.pill.removeFromSuperview()
        if tabs.isEmpty {
            window?.close()
            return
        }
        if index < current || current >= tabs.count { current -= 1 }
        layoutViews()
        select(current)
    }

    private func updateTitles() {
        for tab in tabs { tab.pill.title = tab.session.title }
        window?.title = session?.title ?? "Glassine"
    }

    private func layoutViews() {
        guard let window else { return }
        let panel = root.panel
        let frame = NSRect(x: panel.minX + Metrics.padding.left, y: panel.minY + Metrics.padding.top,
                           width: panel.width - Metrics.padding.left - Metrics.padding.right,
                           height: panel.height - Metrics.padding.top - Metrics.padding.bottom)
        for tab in tabs { tab.session.view.frame = frame }
        let fullScreen = window.styleMask.contains(.fullScreen)
        let left: CGFloat = fullScreen ? 28 : 92
        let width = min(240, max(60, (root.bounds.width - left - 58) / CGFloat(max(1, tabs.count))))
        for (i, tab) in tabs.enumerated() {
            tab.pill.frame = NSRect(x: left + CGFloat(i) * width, y: Metrics.tabTop,
                                    width: width, height: Metrics.titleBar - Metrics.tabTop)
        }
        plus.frame = NSRect(x: left + CGFloat(tabs.count) * width + 8, y: 12, width: 28, height: 28)
        root.activeTab = tabs.indices.contains(current) ? tabs[current].pill.frame : nil
        placeWindowButtons()
        root.needsDisplay = true
    }

    /// Centres the close, minimise and zoom buttons in the taller title bar.
    private func placeWindowButtons() {
        guard let window, !window.styleMask.contains(.fullScreen) else { return }
        let types: [NSWindow.ButtonType] = [.closeButton, .miniaturizeButton, .zoomButton]
        for (i, type) in types.enumerated() {
            guard let button = window.standardWindowButton(type), let bar = button.superview else { continue }
            button.setFrameOrigin(NSPoint(x: 16 + CGFloat(i) * 20,
                                          y: bar.bounds.height - Metrics.titleBar / 2 - button.frame.height / 2))
        }
    }

    @objc private func preferencesChanged() {
        tabs.forEach { $0.session.apply() }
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
        guard tabs.count > 1 else { return true }
        let alert = NSAlert()
        alert.messageText = "Close \(tabs.count) terminal sessions?"
        alert.addButton(withTitle: "Close")
        alert.addButton(withTitle: "Cancel")
        return alert.runModal() == .alertFirstButtonReturn
    }

    func windowWillClose(_ notification: Notification) {
        timer?.invalidate()
        for tab in tabs {
            tab.session.onExit = nil
            tab.session.view.terminate()
        }
        tabs = []
        onClose?()
    }
}
