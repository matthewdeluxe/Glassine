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
        controller.closeCurrentTab()
        try await pause(0.5)
        try expect(controller.tabCount == 1, "closing a tab leaves the other")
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

        // For a person to look at: a picture behind the window in place of the stripes, and three tabs.
        stripes.contentView = Sky()
        controller.newTab(nil)
        try await pause(2)
        type("cd /usr; clear\r")
        controller.select(1)
        try await pause(3)
        _ = try capture("showcase")
        stripes.contentView = Stripes()

        app.showSettings(nil)
        try await pause(2)
        _ = try capture("settings")
        app.settingsWindow?.close()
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
    private func capture(_ name: String) throws -> (red: Int, green: Int, contrast: Int) {
        let file = "\(directory)/\(name).png"
        _ = try shell("/usr/sbin/screencapture -x '\(file)'")
        guard let image = NSImage(contentsOfFile: file)?.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
            throw Failure(message: "no screen capture")
        }
        let screen = NSScreen.screens[0].frame
        let frame = controller.window!.frame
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
