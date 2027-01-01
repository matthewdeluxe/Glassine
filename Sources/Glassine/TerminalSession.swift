import AppKit
import SwiftTerm

/// One shell and the view that draws it.
@MainActor
final class TerminalSession: NSObject, LocalProcessTerminalViewDelegate {
    let view: PaneView
    private var reportedTitle = ""
    var onTitleChange: (() -> Void)?
    var onExit: (() -> Void)?

    let profile: Profile

    init(_ profile: Profile) {
        self.profile = profile
        let preferences = Preferences.shared
        view = PaneView(frame: .zero, font: preferences.font,
                        options: TerminalOptions(scrollback: preferences.scrollback))
        super.init()
        view.processDelegate = self
        view.resize(cols: preferences.columns, rows: preferences.rows)
        apply()
    }

    func start(in directory: String?) {
        var environment = ProcessInfo.processInfo.environment
        environment["TERM"] = "xterm-256color"
        environment["COLORTERM"] = "truecolor"
        environment["TERM_PROGRAM"] = "Glassine"
        // Finder starts apps without a locale, which breaks non-ASCII text in shells and prompts.
        if environment["LANG"] == nil && environment["LC_ALL"] == nil && environment["LC_CTYPE"] == nil {
            environment["LANG"] = "en_US.UTF-8"
        }
        // A leading hyphen makes it a login shell, as other Mac terminals do.
        view.startProcess(executable: profile.command, args: profile.args,
                          environment: environment.map { "\($0.key)=\($0.value)" },
                          execName: profile.isLoginShell ? "-" + profile.name : nil,
                          currentDirectory: profile.cwd ?? directory ?? NSHomeDirectory())
    }

    func apply() {
        let preferences = Preferences.shared
        let theme = preferences.theme
        if view.font != preferences.font { view.font = preferences.font }
        view.installColors(theme.palette)
        view.nativeForegroundColor = NSColor(hex: theme.foreground)
        // The panel behind the view paints the background, so that its padding and the text area never differ.
        view.nativeBackgroundColor = NSColor(hex: theme.background, alpha: 0)
        view.caretColor = NSColor(hex: theme.cursor)
        view.caretTextColor = NSColor(hex: theme.background)
        view.selectedTextBackgroundColor = NSColor(hex: theme.selection)
        let blink = preferences.cursorBlink
        switch preferences.cursorShape {
        case "block": view.setCursorStyle(blink ? .blinkBlock : .steadyBlock)
        case "underline": view.setCursorStyle(blink ? .blinkUnderline : .steadyUnderline)
        default: view.setCursorStyle(blink ? .blinkBar : .steadyBar)
        }
    }

    /// The shell's working directory, read from the process so that no shell setup is needed.
    var directory: String? {
        let pid = view.process.shellPid
        guard pid > 0 else { return nil }
        var info = proc_vnodepathinfo()
        let size = Int32(MemoryLayout<proc_vnodepathinfo>.size)
        guard proc_pidinfo(pid, PROC_PIDVNODEPATHINFO, 0, &info, size) == size else { return nil }
        return withUnsafeBytes(of: &info.pvi_cdir.vip_path) { String(cString: $0.bindMemory(to: CChar.self).baseAddress!) }
    }

    var title: String {
        if !reportedTitle.isEmpty { return reportedTitle }
        guard profile.isLoginShell, let directory else { return profile.name }
        return "\(profile.name) \((directory as NSString).abbreviatingWithTildeInPath)"
    }

    func sizeChanged(source: LocalProcessTerminalView, newCols: Int, newRows: Int) {}
    func setTerminalTitle(source: LocalProcessTerminalView, title: String) {
        reportedTitle = title
        onTitleChange?()
    }
    func hostCurrentDirectoryUpdate(source: SwiftTerm.TerminalView, directory: String?) { onTitleChange?() }
    func processTerminated(source: SwiftTerm.TerminalView, exitCode: Int32?) {
        // A profile that failed, such as an unreachable SSH host, stays so that its message can be read.
        if !profile.isLoginShell && exitCode != 0 {
            view.feed(text: "\r\n[\(profile.name) ended\(exitCode.map { " with code \($0)" } ?? ""). Press Cmd+W to close.]\r\n")
        } else {
            onExit?()
        }
    }
    func processFailedToStart(source: SwiftTerm.TerminalView, error: LocalProcessError) {}
}
