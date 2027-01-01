import AppKit

/// Runs inside the packaged app on the build machine when GLASSINE_SMOKE names a scratch folder. It types
/// into a real shell, checks the results, and captures what is really on screen.
@MainActor
final class SmokeTest {
    private let app: AppDelegate
    private let directory: String
    private var backdrop: NSWindow?

    init(app: AppDelegate, directory: String) {
        self.app = app
        self.directory = directory
    }

    func start() {
        // Each line reaches the build log at once, and a hang ends with a message instead of running on.
        setvbuf(stdout, nil, _IOLBF, 0)
        DispatchQueue.global().asyncAfter(deadline: .now() + 360) {
            print("native smoke test FAILED: still running after six minutes")
            fflush(stdout)
            _exit(2)
        }
        Task { @MainActor in
            do {
                try await run()
                print("native smoke test passed")
                exit(0)
            } catch {
                print("native smoke test FAILED: \(error)")
                exit(1)
            }
        }
    }

    struct Failure: Error { let message: String }

    private func expect(_ condition: Bool, _ message: String) throws {
        if !condition { throw Failure(message: message) }
        print("ok: \(message)")
    }

    private func pause(_ seconds: Double) async throws {
        try await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
    }

    private var controller: TerminalWindowController { app.windows[0] }

    private func type(_ text: String) { controller.session!.view.send(txt: text) }

    private func result(of command: String, _ name: String) async throws -> String {
        let file = "\(directory)/\(name)"
        type("\(command) > '\(file)'\r")
        for _ in 0..<150 {
            if let text = try? String(contentsOfFile: file, encoding: .utf8), text.hasSuffix("\n") {
                return text.trimmingCharacters(in: .whitespacesAndNewlines)
            }
            try await pause(0.1)
        }
        throw Failure(message: "no output from: \(command)")
    }

    private func run() async throws {
        let preferences = Preferences.shared
        try await pause(5)
        try expect(preferences.themeName == "Catppuccin Macchiato" && preferences.opacity == 0.8, "settings from 0.5 are carried over")
        preferences.themeName = "Catppuccin Mocha"
        preferences.opacity = 0.75
        let parsed = Config.parse("# opacity = 0.5\nblur = \"none\"  # off\nfont_size=15\n[theme]\nbackground = \"#000000\"\n[[profiles]]\nname = 'Logs'\ncommand = \"tail\"\nargs = [\"-f\", \"a b\"]\n")
        try expect(parsed.values.count == 2 && parsed.values["font_size"] as? Double == 15 && parsed.theme["background"] == "#000000"
                   && parsed.profiles == [CustomProfile(name: "Logs", command: "tail", args: ["-f", "a b"])], "config file is read correctly")
        let rewritten = Config.setting("opacity", to: 0.5, in: "# opacity = 0.75   # range\n[theme]\n")
        try expect(rewritten == "opacity = 0.5   # range\n[theme]\n", "a saved setting keeps the comments: \(rewritten)")
        let saved = try String(contentsOf: preferences.file, encoding: .utf8)
        try expect(saved.contains("theme_name = \"Catppuccin Mocha\""), "settings are written to the config file")
        try expect(Profiles.sshHosts("Host alpha beta *.lan\n  HostName x\nhost=gamma\nHost -bad\n") == ["alpha", "beta", "gamma"], "SSH hosts are listed")

        // Edited by hand: applies without a restart, and adds a profile.
        try (saved + "\n[[profiles]]\nname = \"Marker\"\ncommand = \"/bin/sh\"\nargs = [\"-c\", \"echo ran > '\(directory)/marker'; exit 3\"]\n")
            .write(to: preferences.file, atomically: true, encoding: .utf8)
        try await pause(2.5)
        let names = preferences.profiles.map(\.name)
        try expect(names == ["zsh", "SSH: example", "Marker"], "profiles: \(names)")
        try expect(app.hotKey.isRegistered, "drop-down hotkey is registered")
        try expect(preferences.font.fontName == "JetBrainsMonoNFM-Regular", "bundled Nerd Font is in use (\(preferences.font.fontName))")
        try expect(controller.session!.view.isUsingMetalRenderer, "Metal renderer is on")
        let environment = try await result(of: "echo $ZSH_NAME $TERM_PROGRAM $LANG", "env")
        try expect(environment == "zsh Glassine en_US.UTF-8", "shell environment: \(environment)")
        let size = try await result(of: "stty size", "size")
        try expect(size == "30 120", "new window has the initial size: \(size)")
        let sub = "\(directory)/folder with space"
        try FileManager.default.createDirectory(atPath: sub, withIntermediateDirectories: true)
        type("cd '\(sub)'\r")
        try await pause(1)
        controller.newTab(nil)
        try await pause(3)
        try expect(controller.tabCount == 2, "a second tab opens")
        let cwd = try await result(of: "pwd -P", "cwd")
        try expect(cwd == sub, "the new tab starts in the same folder")
        controller.closeFocusedPane()
        try await pause(0.5)
        try expect(controller.tabCount == 1, "closing a tab leaves the other")
        // Splits.
        type("cd '\(sub)'\r")
        try await pause(1)
        controller.split(sideBySide: true)
        try await pause(3)
        try expect(controller.paneCount == 2, "the pane splits")
        let beside = try await result(of: "pwd -P", "split-cwd")
        try expect(beside == sub, "the new pane starts in the same folder")
        let half = try await result(of: "stty size", "split-size")
        try expect(Int(half.split(separator: " ").last ?? "0")! < 65, "the new pane has about half the width: \(half)")
        let right = controller.session!
        controller.focus(.left)
        try expect(controller.session! !== right, "focus moves to the pane on the left")
        controller.focus(.right)
        try expect(controller.session! === right, "and back to the right")
        controller.split(sideBySide: false)
        try await pause(2)
        try expect(controller.paneCount == 3, "a pane splits downwards")
        controller.toggleZoom()
        try await pause(1)
        let zoomed = try await result(of: "stty size", "zoom-size")
        try expect(zoomed == "30 120", "a zoomed pane fills the tab: \(zoomed)")
        controller.toggleZoom()
        controller.closeFocusedPane()
        controller.closeFocusedPane()
        try await pause(1)
        try expect(controller.paneCount == 1 && controller.tabCount == 1, "closing panes leaves the first")

        // A paste with several lines asks first; refusing it pastes nothing.
        var asked = 0
        PasteCheck.confirm = { _, lines in asked = lines; return false }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString("touch '\(directory)/pasted'\necho two\n", forType: .string)
        controller.session!.view.paste(self)
        try await pause(1)
        try expect(asked == 2 && !FileManager.default.fileExists(atPath: "\(directory)/pasted"), "risky paste is held back")
        try expect(PasteCheck.riskyLines("one line") == nil && PasteCheck.riskyLines("run\n") == 1, "paste check")

        app.showPalette(nil)
        try await pause(1)
        try expect(controller.palette != nil, "the command palette opens")
        _ = try capture("palette")
        controller.palette!.run(matching: "tab marker")
        try await pause(3)
        try expect(controller.palette == nil && controller.tabCount == 2, "a palette command opens a profile tab")
        try expect(FileManager.default.fileExists(atPath: "\(directory)/marker"), "the profile's command ran")
        try expect(controller.session!.profile.name == "Marker", "a failed profile stays open")
        controller.closeFocusedPane()
        try await pause(1)

        app.toggleQuickTerminal()
        try await pause(3)
        try expect(app.quickTerminal?.window?.isVisible == true, "the drop-down terminal opens")
        _ = try shell("/usr/sbin/screencapture -x '\(directory)/quick.png'")
        app.toggleQuickTerminal()
        try await pause(1)
        controller.window!.makeKeyAndOrderFront(nil)

        controller.newTab(nil)
        try await pause(2)
        type("cd ~; clear; printf '\\ue0b0 \\uf09b \\ue725 -> != ===\\n\\033[7m reverse \\033[0m \\033[44m colour \\033[0m\\n'; ls -G /\r")
        try await pause(2)

        print("memory: \(try shell("/bin/ps -o rss= -p \(ProcessInfo.processInfo.processIdentifier)")) KB resident")

        // Red and green stripes behind the terminal: both must show through, and blur must smear them together.
        let window = controller.window!
        let stripes = NSWindow(contentRect: window.frame.insetBy(dx: -40, dy: -40), styleMask: .borderless, backing: .buffered, defer: false)
        stripes.contentView = Stripes()
        stripes.isReleasedWhenClosed = false
        stripes.hasShadow = false
        stripes.order(.below, relativeTo: window.windowNumber)
        backdrop = stripes
        window.makeKeyAndOrderFront(nil)

        preferences.blur = false
        try await pause(2)
        let clear = try capture("blur-off")
        preferences.blur = true
        try await pause(2)
        let blurred = try capture("blur-on")
        try expect(clear.red > 40 && clear.contrast > 40, "stripes show through without blur")
        try expect(blurred.red > 40 && blurred.green > 40, "what is behind still shows with blur on")
        try expect(blurred.contrast < clear.contrast / 2, "blur smears the stripes")

        // For a person to look at: a picture behind the window in place of the stripes, three tabs and a split.
        stripes.contentView = Sky()
        controller.select(0)
        type("cd /usr/local; clear\r")
        controller.newTab(nil)
        try await pause(2)
        type("cd /usr/share; clear\r")
        controller.select(1)
        try await pause(1)
        type("cd /usr\r")
        try await pause(1)
        controller.split(sideBySide: true)
        try await pause(3)
        controller.focus(.left)
        type("clear; ls -G /usr/share/zsh /usr/local\r")
        try await pause(1)
        controller.focus(.right)
        type("clear; ls -G /usr\r")
        try await pause(2)
        _ = try capture("showcase")
        stripes.contentView = Stripes()

        app.showSettings(nil)
        try await pause(2)
        _ = try capture("settings", of: app.settingsWindow)
        app.settingsWindow?.close()
        stripes.contentView = Sky()
        preferences.themeName = "Catppuccin Latte"
        preferences.opacity = 0.9
        preferences.cursorShape = "block"
        try await pause(2)
        _ = try capture("latte")
    }

    private func shell(_ command: String) throws -> String {
        let process = Process(), pipe = Pipe()
        process.executableURL = URL(fileURLWithPath: "/bin/sh")
        process.arguments = ["-c", command]
        process.standardOutput = pipe
        try process.run()
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        return String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Saves the screen around the terminal window, and measures a short row of pixels in its empty part.
    private func capture(_ name: String, of target: NSWindow? = nil) throws -> (red: Int, green: Int, contrast: Int) {
        let file = "\(directory)/\(name).png"
        _ = try shell("/usr/sbin/screencapture -x '\(file)'")
        guard let image = NSImage(contentsOfFile: file)?.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
            throw Failure(message: "no screen capture")
        }
        let screen = NSScreen.screens[0].frame
        let frame = (target ?? controller.window!).frame
        let scale = CGFloat(image.width) / screen.width
        let bitmap = NSBitmapImageRep(cgImage: image)
        let y = Int((screen.height - frame.maxY + frame.height * 0.8) * scale)
        let start = Int((frame.minX + frame.width * 0.6) * scale)
        var reds: [Int] = [], greens: [Int] = []
        for x in start..<(start + 48) {
            guard let colour = bitmap.colorAt(x: x, y: y) else { continue }
            reds.append(Int(colour.redComponent * 255))
            greens.append(Int(colour.greenComponent * 255))
        }
        let measured = (red: reds.reduce(0, +) / max(1, reds.count), green: greens.reduce(0, +) / max(1, greens.count),
                        contrast: (reds.max() ?? 0) - (reds.min() ?? 0))
        print("\(name): red \(measured.red), green \(measured.green), stripe contrast \(measured.contrast)")

        let around = CGRect(x: (frame.minX - 30) * scale, y: (screen.height - frame.maxY - 30) * scale,
                            width: (frame.width + 60) * scale, height: (frame.height + 60) * scale)
        if let cropped = image.cropping(to: around),
           let png = NSBitmapImageRep(cgImage: cropped).representation(using: .png, properties: [:]) {
            try png.write(to: URL(fileURLWithPath: "\(directory)/\(name)-window.png"))
        }
        return measured
    }
}

private final class Stripes: NSView {
    override func draw(_ dirtyRect: NSRect) {
        var x: CGFloat = 0
        while x < bounds.width {
            NSColor.red.setFill()
            NSRect(x: x, y: 0, width: 6, height: bounds.height).fill()
            NSColor.green.setFill()
            NSRect(x: x + 6, y: 0, width: 6, height: bounds.height).fill()
            x += 12
        }
    }
}

private final class Sky: NSView {
    override func draw(_ dirtyRect: NSRect) {
        NSGradient(colors: [NSColor(hex: 0x0b1026), NSColor(hex: 0x3b2a63), NSColor(hex: 0x1d5c7a), NSColor(hex: 0x0b1026)])!
            .draw(in: bounds, angle: 35)
        for i in 0..<420 {
            let size = CGFloat(1 + i % 3)
            NSColor(white: 1, alpha: 0.35 + CGFloat(i % 5) * 0.13).setFill()
            NSBezierPath(ovalIn: NSRect(x: CGFloat((i * 137) % Int(bounds.width)), y: CGFloat((i * 311 + i * i * 7) % Int(bounds.height)),
                                        width: size, height: size)).fill()
        }
    }
}
