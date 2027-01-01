import AppKit
import CoreText
import SwiftUI

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    private(set) var windows: [TerminalWindowController] = []
    private(set) var settingsWindow: NSWindow?

    private var front: TerminalWindowController? {
        windows.first { $0.window === NSApp.keyWindow } ?? windows.last
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        registerFonts()
        NSApp.mainMenu = makeMenu()
        openWindow(directory: nil)
        NSApp.activate(ignoringOtherApps: true)
        if let directory = ProcessInfo.processInfo.environment["GLASSINE_SMOKE"] {
            SmokeTest(app: self, directory: directory).start()
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if windows.isEmpty { openWindow(directory: nil) }
        return true
    }

    private func registerFonts() {
        guard let folder = Bundle.main.resourceURL?.appendingPathComponent("fonts"),
              let files = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil) else { return }
        for file in files where file.pathExtension == "ttf" {
            CTFontManagerRegisterFontsForURL(file as CFURL, .process, nil)
        }
    }

    func openWindow(directory: String?) {
        let previous = front?.window
        let controller = TerminalWindowController(directory: directory)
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
        if let key = NSApp.keyWindow, key === settingsWindow { key.close() } else { front?.closeCurrentTab() }
    }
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
        menu("Glassine", [
            item("About Glassine", #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
            .separator(),
            item("Settings…", #selector(showSettings(_:)), ","),
            .separator(),
            item("Hide Glassine", #selector(NSApplication.hide(_:)), "h"),
            item("Quit Glassine", #selector(NSApplication.terminate(_:)), "q"),
        ])
        menu("File", [
            item("New Window", #selector(newWindow(_:)), "n"),
            item("New Tab", #selector(newTab(_:)), "t"),
            .separator(),
            item("Close Tab", #selector(closeTab(_:)), "w"),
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
            item("Toggle Blur", #selector(toggleBlur(_:)), "u", [.command, .shift]),
            item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ])
        menu("Window", [
            item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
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
