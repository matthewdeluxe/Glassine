import AppKit
import SwiftTerm

/// One shell and the view that draws it.
@MainActor
final class TerminalSession: NSObject, LocalProcessTerminalViewDelegate {
    let view: LocalProcessTerminalView
    private var reportedTitle = ""
    var onTitleChange: (() -> Void)?
    var onExit: (() -> Void)?

    /// The account's login shell, unless the automated test names another.
    private let program: String = {
        let environment = ProcessInfo.processInfo.environment
        if let path = environment["GLASSINE_SHELL"] { return path }
        if let entry = getpwuid(getuid()), let path = entry.pointee.pw_shell { return String(cString: path) }
        return environment["SHELL"] ?? "/bin/zsh"
    }()

    override init() {
        let preferences = Preferences.shared
        view = LocalProcessTerminalView(frame: .zero, font: preferences.font,
                                        options: TerminalOptions(scrollback: 10000))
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
        view.startProcess(executable: program, args: [], environment: environment.map { "\($0.key)=\($0.value)" },
                          execName: "-" + (program as NSString).lastPathComponent,
                          currentDirectory: directory ?? NSHomeDirectory())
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
        let name = (program as NSString).lastPathComponent
        guard let directory else { return name }
        return "\(name) \((directory as NSString).abbreviatingWithTildeInPath)"
    }

    func sizeChanged(source: LocalProcessTerminalView, newCols: Int, newRows: Int) {}
    func setTerminalTitle(source: LocalProcessTerminalView, title: String) {
        reportedTitle = title
        onTitleChange?()
    }
    func hostCurrentDirectoryUpdate(source: SwiftTerm.TerminalView, directory: String?) { onTitleChange?() }
    func processTerminated(source: SwiftTerm.TerminalView, exitCode: Int32?) { onExit?() }
    func processFailedToStart(source: SwiftTerm.TerminalView, error: LocalProcessError) {}
}
