import AppKit
import SwiftUI

extension Notification.Name {
    static let preferencesChanged = Notification.Name("GlassinePreferencesChanged")
}

/// Settings, kept in `config.toml`. Every change applies at once, whether made here or by editing the file.
@MainActor
final class Preferences: ObservableObject {
    static let shared = Preferences()
    static let bundledFont = "JetBrainsMono NFM"

    let file: URL
    private var text = ""
    private var loading = false
    private var watcher: Timer?
    private(set) var config = Config()

    @Published var themeName = "" { didSet { save("theme_name", themeName) } }
    @Published var opacity = 0.75 { didSet { save("opacity", opacity) } }
    @Published var blur = true { didSet { save("blur", blur ? "acrylic" : "none") } }
    @Published var fontFamily = "" { didSet { save("font_family", fontFamily) } }
    @Published var fontSize = 13.0 { didSet { save("font_size", fontSize) } }
    /// "bar", "block" or "underline".
    @Published var cursorShape = "bar" { didSet { save("cursor_style", cursorShape) } }
    @Published var cursorBlink = true { didSet { save("cursor_blink", cursorBlink) } }
    @Published var columns = 120 { didSet { save("initial_cols", columns) } }
    @Published var rows = 30 { didSet { save("initial_rows", rows) } }
    @Published var pasteWarning = true { didSet { save("paste_warning", pasteWarning) } }
    @Published var hotKey = true { didSet { save("quick_hotkey", hotKey ? "Alt+`" : "") } }
    @Published var defaultProfile = "" { didSet { save("default_profile", defaultProfile) } }
    @Published private(set) var profiles: [Profile] = []
    var scrollback: Int { Int(number("scrollback", 10000, 0...200000)) }

    private init() {
        let environment = ProcessInfo.processInfo.environment
        // The automated test names its own file, and must not read or change real settings.
        if let scratch = environment["GLASSINE_SMOKE"] {
            file = URL(fileURLWithPath: environment["GLASSINE_CONFIG"] ?? scratch + "/config.toml")
        } else {
            file = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
                .appendingPathComponent("Glassine/config.toml")
        }
        load((try? String(contentsOf: file, encoding: .utf8)) ?? "")
        watcher = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.reloadIfChanged() }
        }
    }

    private func number(_ key: String, _ fallback: Double, _ range: ClosedRange<Double>) -> Double {
        min(range.upperBound, max(range.lowerBound, config.values[key] as? Double ?? fallback))
    }

    private func load(_ new: String) {
        loading = true
        text = new
        config = Config.parse(new)
        let values = config.values
        themeName = values["theme_name"] as? String ?? "Catppuccin Mocha"
        opacity = number("opacity", 0.75, 0.3...1)
        blur = values["blur"] as? String != "none"
        fontFamily = values["font_family"] as? String ?? Preferences.bundledFont
        fontSize = number("font_size", 13, 6...48)
        cursorShape = values["cursor_style"] as? String ?? "bar"
        cursorBlink = values["cursor_blink"] as? Bool ?? true
        columns = Int(number("initial_cols", 120, 40...400))
        rows = Int(number("initial_rows", 30, 10...150))
        pasteWarning = values["paste_warning"] as? Bool ?? true
        hotKey = values["quick_hotkey"] as? String != ""
        defaultProfile = values["default_profile"] as? String ?? ""
        profiles = Profiles.all(config)
        loading = false
    }

    /// Also picks up new hosts in `~/.ssh/config` the next time this file changes or a list is opened.
    func refreshProfiles() { profiles = Profiles.all(config) }

    func reloadIfChanged() {
        let new = (try? String(contentsOf: file, encoding: .utf8)) ?? ""
        guard new != text else { return }
        load(new)
        NotificationCenter.default.post(name: .preferencesChanged, object: nil)
    }

    private func save(_ key: String, _ value: Any) {
        guard !loading else { return }
        // Keep what was edited by hand since the last look.
        let current = (try? String(contentsOf: file, encoding: .utf8)) ?? ""
        text = Config.setting(key, to: value, in: current.isEmpty ? Config.template : current)
        write()
        config = Config.parse(text)
        // Posted after the property has its new value.
        NotificationCenter.default.post(name: .preferencesChanged, object: nil)
    }

    private func write() {
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? text.write(to: file, atomically: true, encoding: .utf8)
    }

    func openFile() {
        if !FileManager.default.fileExists(atPath: file.path) {
            text = Config.template
            write()
        }
        NSWorkspace.shared.open([file], withApplicationAt: URL(fileURLWithPath: "/System/Applications/TextEdit.app"),
                                configuration: NSWorkspace.OpenConfiguration())
    }

    /// The preset, with any `[theme]` colours on top.
    var theme: Theme { Theme.named(themeName).overriding(config.theme) }

    var font: NSFont {
        let size = CGFloat(fontSize)
        return NSFontManager.shared.font(withFamily: fontFamily, traits: [], weight: 5, size: size)
            ?? NSFont(name: "JetBrainsMonoNFM-Regular", size: size)
            ?? .monospacedSystemFont(ofSize: size, weight: .regular)
    }
}

@MainActor
struct SettingsView: View {
    @ObservedObject var preferences = Preferences.shared

    private let families: [String] = {
        let manager = NSFontManager.shared
        let mono = manager.availableFontFamilies.filter { family in
            manager.font(withFamily: family, traits: [], weight: 5, size: 12)?.isFixedPitch == true
        }
        return Array(Set(mono + [Preferences.bundledFont])).sorted()
    }()

    var body: some View {
        Form {
            Section("Appearance") {
                Picker("Theme", selection: $preferences.themeName) {
                    ForEach(Theme.all, id: \.name) { Text($0.name).tag($0.name) }
                }
                Slider(value: $preferences.opacity, in: 0.3...1) {
                    Text("Opacity \(Int((preferences.opacity * 100).rounded()))%")
                }
                Toggle("Blur behind the window", isOn: $preferences.blur)
            }
            Section("Text") {
                Picker("Font", selection: $preferences.fontFamily) {
                    ForEach(families, id: \.self) { Text($0).tag($0) }
                }
                Stepper("Size \(Int(preferences.fontSize)) pt", value: $preferences.fontSize, in: 6...48)
                Picker("Cursor", selection: $preferences.cursorShape) {
                    Text("Bar").tag("bar")
                    Text("Block").tag("block")
                    Text("Underline").tag("underline")
                }
                Toggle("Blinking cursor", isOn: $preferences.cursorBlink)
            }
            Section("Behaviour") {
                Toggle("Warn before pasting several lines", isOn: $preferences.pasteWarning)
                Toggle("Drop-down terminal with ⌥` from any app", isOn: $preferences.hotKey)
            }
            Section("New tabs") {
                Picker("Open", selection: $preferences.defaultProfile) {
                    Text("Login shell").tag("")
                    ForEach(preferences.profiles.filter { !$0.isLoginShell }, id: \.name) { Text($0.name).tag($0.name) }
                }
            }
            Section("New windows") {
                Stepper("Columns \(preferences.columns)", value: $preferences.columns, in: 40...400, step: 5)
                Stepper("Rows \(preferences.rows)", value: $preferences.rows, in: 10...150)
            }
            Section {
                Button("Open config.toml") { preferences.openFile() }
            } footer: {
                if !preferences.config.ignored.isEmpty {
                    Text("Not understood in config.toml: \(preferences.config.ignored.joined(separator: "; "))")
                }
            }
        }
        .formStyle(.grouped)
        .frame(width: 460, height: 620)
    }
}
