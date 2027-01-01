import AppKit
import CoreText
import SwiftUI

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private(set) var windows: [TerminalWindowController] = []
    private(set) var settingsWindow: NSWindow?

    private(set) var quickTerminal: TerminalWindowController?
    let hotKey = HotKey()
    private var previousApp: NSRunningApplication?

    private var front: TerminalWindowController? {
        if let quickTerminal, quickTerminal.window === NSApp.keyWindow { return quickTerminal }
        return windows.first { $0.window === NSApp.keyWindow } ?? windows.last
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        registerFonts()
        NSApp.mainMenu = makeMenu()
        openWindow(directory: nil)
        updateHotKey()
        NotificationCenter.default.addObserver(self, selector: #selector(updateHotKey), name: .preferencesChanged, object: nil)
        NSApp.activate(ignoringOtherApps: true)
        if let directory = ProcessInfo.processInfo.environment["GLASSINE_SMOKE"] {
            SmokeTest(app: self, directory: directory).start()
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if windows.isEmpty { openWindow(directory: nil) }
        return true
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        let count = windows.reduce(0) { $0 + $1.sessionCount } + (quickTerminal?.sessionCount ?? 0)
        guard count > 1 else { return .terminateNow }
        let alert = NSAlert()
        alert.messageText = "Quit and end \(count) terminal sessions?"
        alert.addButton(withTitle: "Quit")
        alert.addButton(withTitle: "Cancel")
        return alert.runModal() == .alertFirstButtonReturn ? .terminateNow : .terminateCancel
    }

    @objc private func updateHotKey() {
        if Preferences.shared.hotKey {
            hotKey.register { [weak self] in self?.toggleQuickTerminal() }
        } else {
            hotKey.unregister()
        }
    }

    /// Drops a terminal down from the top of the screen the pointer is on, or puts it away.
    func toggleQuickTerminal() {
        if let window = quickTerminal?.window, window.isVisible, window.isKeyWindow {
            window.orderOut(nil)
            previousApp?.activate()
            return
        }
        let front = NSWorkspace.shared.frontmostApplication
        previousApp = front == NSRunningApplication.current ? nil : front
        if quickTerminal == nil {
            let controller = TerminalWindowController(quick: true)
            controller.onClose = { [weak self] in self?.quickTerminal = nil }
            quickTerminal = controller
        }
        guard let window = quickTerminal?.window,
              let screen = NSScreen.screens.first(where: { $0.frame.contains(NSEvent.mouseLocation) }) ?? NSScreen.main else { return }
        let area = screen.visibleFrame
        let height = (area.height * 0.45).rounded()
        window.setFrame(NSRect(x: area.minX, y: area.maxY - height, width: area.width, height: height), display: true)
        NSApp.activate(ignoringOtherApps: true)
        window.makeKeyAndOrderFront(nil)
    }

    private func registerFonts() {
        guard let folder = Bundle.main.resourceURL?.appendingPathComponent("fonts"),
              let files = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil) else { return }
        for file in files where file.pathExtension == "ttf" {
            CTFontManagerRegisterFontsForURL(file as CFURL, .process, nil)
        }
    }

    func openWindow(directory: String?, profile: Profile? = nil) {
        let previous = front?.window
        let controller = TerminalWindowController(directory: directory, profile: profile)
        controller.onClose = { [weak self, weak controller] in self?.windows.removeAll { $0 === controller } }
        windows.append(controller)
        if let previous, let window = controller.window {
            window.setFrameTopLeftPoint(NSPoint(x: previous.frame.minX + 28, y: previous.frame.maxY - 28))
        }
        controller.showWindow(nil)
        controller.window?.makeKeyAndOrderFront(nil)
    }

    @objc func newWindow(_ sender: Any?) { openWindow(directory: front?.session?.directory) }
    @objc func newTab(_ sender: Any?) {
        if let front { front.newTab(sender) } else { openWindow(directory: nil) }
    }
    @objc func closeTab(_ sender: Any?) {
        if let key = NSApp.keyWindow, key === settingsWindow { key.close() } else { front?.closeFocusedPane() }
    }
    @objc func splitRight(_ sender: Any?) { front?.split(sideBySide: true) }
    @objc func splitDown(_ sender: Any?) { front?.split(sideBySide: false) }
    @objc func focusLeft(_ sender: Any?) { front?.focus(.left) }
    @objc func focusRight(_ sender: Any?) { front?.focus(.right) }
    @objc func focusUp(_ sender: Any?) { front?.focus(.up) }
    @objc func focusDown(_ sender: Any?) { front?.focus(.down) }
    @objc func zoomPane(_ sender: Any?) { front?.toggleZoom() }
    @objc func quickTerminalMenu(_ sender: Any?) { toggleQuickTerminal() }
    @objc func nextTab(_ sender: Any?) { front?.selectNext(1) }
    @objc func previousTab(_ sender: Any?) { front?.selectNext(-1) }
    @objc func pickTab(_ sender: NSMenuItem) { front?.select(sender.tag) }
    @objc func biggerText(_ sender: Any?) { Preferences.shared.fontSize = min(48, Preferences.shared.fontSize + 1) }
    @objc func smallerText(_ sender: Any?) { Preferences.shared.fontSize = max(6, Preferences.shared.fontSize - 1) }
    @objc func defaultText(_ sender: Any?) { Preferences.shared.fontSize = 13 }
    @objc func toggleBlur(_ sender: Any?) { Preferences.shared.blur.toggle() }
    @objc func clearTerminal(_ sender: Any?) {
        guard let view = front?.session?.view else { return }
        view.clearScrollback()
        view.send(txt: "\u{0c}")
    }

    func commands() -> [Command] {
        Preferences.shared.refreshProfiles()
        var list: [Command] = []
        for profile in Preferences.shared.profiles {
            list.append(Command(title: "New tab: \(profile.name)") { [weak self] in self?.openTab(profile) })
            list.append(Command(title: "Split with: \(profile.name)") { [weak self] in self?.front?.split(sideBySide: true, profile: profile) })
        }
        func add(_ title: String, _ keys: String = "", _ run: @escaping () -> Void) {
            list.append(Command(title: title, keys: keys, run: run))
        }
        add("New window", "⌘N") { [weak self] in self?.newWindow(nil) }
        add("New tab", "⌘T") { [weak self] in self?.newTab(nil) }
        add("Split right", "⌘D") { [weak self] in self?.splitRight(nil) }
        add("Split down", "⇧⌘D") { [weak self] in self?.splitDown(nil) }
        add("Zoom pane", "⇧⌘↩") { [weak self] in self?.zoomPane(nil) }
        add("Close pane", "⌘W") { [weak self] in self?.closeTab(nil) }
        add("Clear", "⌘K") { [weak self] in self?.clearTerminal(nil) }
        add("Find", "⌘F") { [weak self] in
            let item = NSMenuItem()
            item.tag = Int(NSFindPanelAction.showFindPanel.rawValue)
            self?.front?.session?.view.performFindPanelAction(item)
        }
        add("Toggle blur", "⇧⌘U") { Preferences.shared.blur.toggle() }
        for theme in Theme.all { add("Theme: \(theme.name)") { Preferences.shared.themeName = theme.name } }
        add("Drop-down terminal", "⌥`") { [weak self] in self?.toggleQuickTerminal() }
        add("Settings", "⌘,") { [weak self] in self?.showSettings(nil) }
        add("Open config.toml") { Preferences.shared.openFile() }
        return list
    }

    private func openTab(_ profile: Profile) {
        if let front, !front.quick { front.openTab(profile) } else { openWindow(directory: nil, profile: profile) }
    }

    @objc func showPalette(_ sender: Any?) {
        if front == nil { openWindow(directory: nil) }
        front?.togglePalette(commands())
    }

    /// Fills the "New Tab With" menu each time it opens.
    func menuNeedsUpdate(_ menu: NSMenu) {
        Preferences.shared.refreshProfiles()
        menu.removeAllItems()
        for profile in Preferences.shared.profiles {
            let item = NSMenuItem(title: profile.name, action: #selector(newTabWithProfile(_:)), keyEquivalent: "")
            item.representedObject = profile.name
            menu.addItem(item)
        }
    }

    @objc func newTabWithProfile(_ sender: NSMenuItem) {
        guard let name = sender.representedObject as? String,
              let profile = Preferences.shared.profiles.first(where: { $0.name == name }) else { return }
        openTab(profile)
    }

    @objc func openConfig(_ sender: Any?) { Preferences.shared.openFile() }

    @objc func showSettings(_ sender: Any?) {
        if settingsWindow == nil {
            let window = NSWindow(contentViewController: NSHostingController(rootView: SettingsView()))
            window.styleMask = [.titled, .closable]
            window.title = "Settings"
            window.isReleasedWhenClosed = false
            window.center()
            settingsWindow = window
        }
        settingsWindow?.makeKeyAndOrderFront(nil)
    }

    private func makeMenu() -> NSMenu {
        let main = NSMenu()
        func menu(_ title: String, _ items: [NSMenuItem]) {
            let item = NSMenuItem()
            let submenu = NSMenu(title: title)
            items.forEach(submenu.addItem)
            item.submenu = submenu
            main.addItem(item)
        }
        func item(_ title: String, _ action: Selector, _ key: String = "",
                  _ modifiers: NSEvent.ModifierFlags = .command, tag: Int = 0) -> NSMenuItem {
            let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
            item.keyEquivalentModifierMask = modifiers
            item.tag = tag
            return item
        }
        let profileMenu = NSMenuItem(title: "New Tab With", action: nil, keyEquivalent: "")
        profileMenu.submenu = NSMenu(title: "New Tab With")
        profileMenu.submenu?.delegate = self
        menu("Glassine", [
            item("About Glassine", #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
            .separator(),
            item("Settings…", #selector(showSettings(_:)), ","),
            item("Open config.toml", #selector(openConfig(_:))),
            .separator(),
            item("Hide Glassine", #selector(NSApplication.hide(_:)), "h"),
            item("Quit Glassine", #selector(NSApplication.terminate(_:)), "q"),
        ])
        menu("File", [
            item("New Window", #selector(newWindow(_:)), "n"),
            item("New Tab", #selector(newTab(_:)), "t"),
            profileMenu,
            item("Split Right", #selector(splitRight(_:)), "d"),
            item("Split Down", #selector(splitDown(_:)), "d", [.command, .shift]),
            item("Drop-down Terminal", #selector(quickTerminalMenu(_:)), "`", .option),
            .separator(),
            item("Close", #selector(closeTab(_:)), "w"),
        ])
        // These actions have no target, so they go to the focused terminal.
        menu("Edit", [
            item("Copy", #selector(NSText.copy(_:)), "c"),
            item("Paste", #selector(NSText.paste(_:)), "v"),
            item("Select All", #selector(NSText.selectAll(_:)), "a"),
            .separator(),
            item("Find…", #selector(NSTextView.performFindPanelAction(_:)), "f", tag: Int(NSFindPanelAction.showFindPanel.rawValue)),
            item("Find Next", #selector(NSTextView.performFindPanelAction(_:)), "g", tag: Int(NSFindPanelAction.next.rawValue)),
            .separator(),
            item("Clear", #selector(clearTerminal(_:)), "k"),
        ])
        menu("View", [
            item("Bigger Text", #selector(biggerText(_:)), "="),
            item("Smaller Text", #selector(smallerText(_:)), "-"),
            item("Default Text Size", #selector(defaultText(_:)), "0"),
            .separator(),
            item("Command Palette", #selector(showPalette(_:)), "p", [.command, .shift]),
            item("Zoom Pane", #selector(zoomPane(_:)), "\r", [.command, .shift]),
            item("Toggle Blur", #selector(toggleBlur(_:)), "u", [.command, .shift]),
            item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ])
        menu("Window", [
            item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
            item("Pane on the Left", #selector(focusLeft(_:)), String(UnicodeScalar(NSLeftArrowFunctionKey)!), [.command, .option]),
            item("Pane on the Right", #selector(focusRight(_:)), String(UnicodeScalar(NSRightArrowFunctionKey)!), [.command, .option]),
            item("Pane Above", #selector(focusUp(_:)), String(UnicodeScalar(NSUpArrowFunctionKey)!), [.command, .option]),
            item("Pane Below", #selector(focusDown(_:)), String(UnicodeScalar(NSDownArrowFunctionKey)!), [.command, .option]),
            .separator(),
            item("Next Tab", #selector(nextTab(_:)), "\t", .control),
            item("Previous Tab", #selector(previousTab(_:)), "\t", [.control, .shift]),
            .separator(),
        ] + (1...9).map { item("Tab \($0)", #selector(pickTab(_:)), "\($0)", tag: $0 - 1) })
        return main
    }
}

@main
enum Glassine {
    @MainActor
    static func main() {
        let app = NSApplication.shared
        let delegate = AppDelegate()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        withExtendedLifetime(delegate) { app.run() }
    }
}
