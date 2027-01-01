import AppKit
import SwiftUI

extension Notification.Name {
    static let preferencesChanged = Notification.Name("GlassinePreferencesChanged")
}

/// Settings, kept in the standard macOS preferences. Every change applies at once.
@MainActor
final class Preferences: ObservableObject {
    static let shared = Preferences()
    static let bundledFont = "JetBrainsMono NFM"

    private let store: UserDefaults

    @Published var themeName: String { didSet { save(themeName, "theme") } }
    @Published var opacity: Double { didSet { save(opacity, "opacity") } }
    @Published var blur: Bool { didSet { save(blur, "blur") } }
    @Published var fontFamily: String { didSet { save(fontFamily, "fontFamily") } }
    @Published var fontSize: Double { didSet { save(fontSize, "fontSize") } }
    /// "bar", "block" or "underline".
    @Published var cursorShape: String { didSet { save(cursorShape, "cursorShape") } }
    @Published var cursorBlink: Bool { didSet { save(cursorBlink, "cursorBlink") } }
    @Published var columns: Int { didSet { save(columns, "columns") } }
    @Published var rows: Int { didSet { save(rows, "rows") } }
    @Published var pasteWarning: Bool { didSet { save(pasteWarning, "pasteWarning") } }
    @Published var hotKey: Bool { didSet { save(hotKey, "hotKey") } }
    let scrollback: Int

    private init() {
        // The automated test must not read or change real settings.
        if ProcessInfo.processInfo.environment["GLASSINE_SMOKE"] != nil {
            let suite = "dev.glassine.smoke"
            UserDefaults.standard.removePersistentDomain(forName: suite)
            store = UserDefaults(suiteName: suite)!
        } else {
            store = .standard
        }
        ElectronImport.run(into: store)
        themeName = store.string(forKey: "theme") ?? "Catppuccin Mocha"
        opacity = store.object(forKey: "opacity") as? Double ?? 0.75
        blur = store.object(forKey: "blur") as? Bool ?? true
        fontFamily = store.string(forKey: "fontFamily") ?? Preferences.bundledFont
        fontSize = store.object(forKey: "fontSize") as? Double ?? 13
        cursorShape = store.string(forKey: "cursorShape") ?? "bar"
        cursorBlink = store.object(forKey: "cursorBlink") as? Bool ?? true
        columns = store.object(forKey: "columns") as? Int ?? 120
        rows = store.object(forKey: "rows") as? Int ?? 30
        pasteWarning = store.object(forKey: "pasteWarning") as? Bool ?? true
        hotKey = store.object(forKey: "hotKey") as? Bool ?? true
        scrollback = store.object(forKey: "scrollback") as? Int ?? 10000
    }

    private func save(_ value: Any, _ key: String) {
        store.set(value, forKey: key)
        // Posted after the property has its new value.
        NotificationCenter.default.post(name: .preferencesChanged, object: nil)
    }

    var theme: Theme { Theme.named(themeName) }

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
            Section("New windows") {
                Stepper("Columns \(preferences.columns)", value: $preferences.columns, in: 40...400, step: 5)
                Stepper("Rows \(preferences.rows)", value: $preferences.rows, in: 10...150)
            }
        }
        .formStyle(.grouped)
        .frame(width: 460, height: 620)
    }
}
