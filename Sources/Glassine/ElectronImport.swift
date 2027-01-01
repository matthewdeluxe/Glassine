import Foundation

/// Reads the settings of Glassine 0.5 and earlier, which were kept in a TOML file.
enum ElectronImport {
    static var file: URL? {
        let environment = ProcessInfo.processInfo.environment
        // The automated test names its own file, and never reads real settings.
        if environment["GLASSINE_SMOKE"] != nil { return environment["GLASSINE_IMPORT"].map { URL(fileURLWithPath: $0) } }
        return FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
            .appendingPathComponent("Glassine/config.toml")
    }

    /// The top-level `key = value` lines, turned into this app's preference keys.
    static func preferences(from text: String) -> [String: Any] {
        var found: [String: Any] = [:]
        for line in text.split(whereSeparator: \.isNewline) {
            let line = line.trimmingCharacters(in: .whitespaces)
            // Tables ([theme], [keys], [[profiles]]) have no counterpart here.
            if line.hasPrefix("[") { break }
            guard !line.hasPrefix("#"), let equals = line.firstIndex(of: "=") else { continue }
            let key = line[..<equals].trimmingCharacters(in: .whitespaces)
            var value = line[line.index(after: equals)...].trimmingCharacters(in: .whitespaces)
            var string: String?
            if let quote = value.first, quote == "\"" || quote == "'" {
                let rest = value.dropFirst()
                if let end = rest.firstIndex(of: quote) { string = String(rest[..<end]) }
            } else {
                value = value.split(separator: "#").first.map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
            }
            let number = Double(value.replacingOccurrences(of: "_", with: ""))
            let flag = Bool(value)
            switch key {
            case "theme_name": if let string { found["theme"] = string }
            case "blur": if let string { found["blur"] = string != "none" }
            case "font_family": if let string { found["fontFamily"] = string }
            case "cursor_style": if let string, ["bar", "block", "underline"].contains(string) { found["cursorShape"] = string }
            case "opacity": if let number { found["opacity"] = min(1, max(0.3, number)) }
            case "font_size": if let number { found["fontSize"] = min(48, max(6, number)) }
            case "initial_cols": if let number { found["columns"] = Int(min(400, max(40, number))) }
            case "initial_rows": if let number { found["rows"] = Int(min(150, max(10, number))) }
            case "scrollback": if let number { found["scrollback"] = Int(min(200000, max(0, number))) }
            case "cursor_blink": if let flag { found["cursorBlink"] = flag }
            case "paste_warning": if let flag { found["pasteWarning"] = flag }
            default: break
            }
        }
        return found
    }

    /// Once only, so that later changes here are never overwritten.
    static func run(into store: UserDefaults) {
        guard !store.bool(forKey: "importedSettings") else { return }
        store.set(true, forKey: "importedSettings")
        guard let file, let text = try? String(contentsOf: file, encoding: .utf8) else { return }
        for (key, value) in preferences(from: text) { store.set(value, forKey: key) }
    }
}
