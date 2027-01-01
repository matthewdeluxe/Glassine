import Foundation

/// A custom `[[profiles]]` entry.
struct CustomProfile: Equatable {
    var name = "", command = ""
    var args: [String] = []
    var cwd: String?
}

/// The parts of `config.toml` that Glassine reads. The format is the one Glassine 0.5 used, so an existing file
/// keeps working. Only one-line values are understood.
struct Config {
    var values: [String: Any] = [:]
    var theme: [String: String] = [:]
    var profiles: [CustomProfile] = []
    /// Lines that could not be understood.
    var ignored: [String] = []

    static let template = """
    # Saved changes apply immediately. Remove the leading # to override a default.

    # opacity = 0.75            # 0.3 to 1.0
    # blur = "acrylic"          # "none" turns blur off
    # font_family = "JetBrainsMono NFM"
    # font_size = 13
    # theme_name = "Catppuccin Mocha"  # or Macchiato, Frappé, Latte
    # cursor_style = "bar"      # "bar", "block" or "underline"
    # cursor_blink = true
    # initial_cols = 120        # size of a new window, in characters
    # initial_rows = 30
    # scrollback = 10000
    # default_profile = ""      # a profile name, e.g. "SSH: server"
    # quick_hotkey = "Alt+`"    # Option+` drop-down terminal; "" turns it off
    # paste_warning = true
    # ssh_hosts = true          # list hosts from ~/.ssh/config as profiles

    # [theme]
    # background = "#1e1e2e"
    # foreground = "#cdd6f4"

    # [[profiles]]
    # name = "Prod server"
    # command = "ssh"
    # args = ["admin@prod.example.com"]

    """

    static func parse(_ text: String) -> Config {
        var config = Config()
        var section = ""
        for raw in text.split(whereSeparator: \.isNewline) {
            let line = raw.trimmingCharacters(in: .whitespaces)
            if line.isEmpty || line.hasPrefix("#") { continue }
            if line.hasPrefix("[") {
                section = line.split(separator: "#")[0].trimmingCharacters(in: .whitespaces)
                if section == "[[profiles]]" { config.profiles.append(CustomProfile()) }
                continue
            }
            guard let equals = line.firstIndex(of: "="),
                  let value = value(of: line[line.index(after: equals)...].trimmingCharacters(in: .whitespaces)) else {
                config.ignored.append(line)
                continue
            }
            let key = line[..<equals].trimmingCharacters(in: .whitespaces)
            switch section {
            case "": config.values[key] = value
            case "[theme]": if let colour = value as? String { config.theme[key] = colour }
            case "[[profiles]]":
                let last = config.profiles.count - 1
                switch key {
                case "name": config.profiles[last].name = value as? String ?? ""
                case "command": config.profiles[last].command = value as? String ?? ""
                case "args": config.profiles[last].args = value as? [String] ?? []
                case "cwd": config.profiles[last].cwd = value as? String
                default: break
                }
            default: break
            }
        }
        config.profiles.removeAll { $0.name.isEmpty || $0.command.isEmpty }
        return config
    }

    private static func value(of text: String) -> Any? {
        var rest = Substring(text)
        guard let first = rest.first else { return nil }
        if first == "\"" || first == "'" { return string(&rest) }
        if first == "[" {
            rest = rest.dropFirst()
            var items: [String] = []
            while true {
                rest = rest.drop { $0 == " " || $0 == "," }
                if rest.first == "]" { return items }
                guard let item = string(&rest) else { return nil }
                items.append(item)
            }
        }
        let bare = text.split(separator: "#").first.map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
        if let flag = Bool(bare) { return flag }
        return Double(bare.replacingOccurrences(of: "_", with: ""))
    }

    /// Reads a quoted string from the front of `rest`.
    private static func string(_ rest: inout Substring) -> String? {
        guard let quote = rest.first, quote == "\"" || quote == "'" else { return nil }
        rest = rest.dropFirst()
        var result = ""
        while let character = rest.popFirst() {
            if character == quote { return result }
            // Single-quoted strings are literal.
            if character == "\\", quote == "\"", let next = rest.popFirst() {
                result.append(next == "n" ? "\n" : next == "t" ? "\t" : next)
            } else {
                result.append(character)
            }
        }
        return nil
    }

    static func literal(_ value: Any) -> String {
        switch value {
        case let text as String:
            return "\"" + text.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"") + "\""
        case let number as Double:
            return number == number.rounded() ? String(Int(number)) : String((number * 100).rounded() / 100)
        default:
            return "\(value)"
        }
    }

    /// Sets one top-level key, keeping the rest of the file, comments included, as it was.
    static func setting(_ key: String, to value: Any, in text: String) -> String {
        var lines = text.components(separatedBy: "\n")
        let table = lines.firstIndex { $0.trimmingCharacters(in: .whitespaces).hasPrefix("[") }
        let top = lines[..<(table ?? lines.count)]
        let name = NSRegularExpression.escapedPattern(for: key)
        func find(_ pattern: String) -> Int? { top.firstIndex { $0.range(of: pattern, options: .regularExpression) != nil } }
        let at = find("^\\s*\(name)\\s*=") ?? find("^\\s*#\\s*\(name)\\s*=")
        var line = "\(key) = \(literal(value))"
        if let at, let comment = lines[at].dropFirst().range(of: "\\s+#[^\"']*$", options: .regularExpression) {
            line += lines[at][comment]
        }
        if let at { lines[at] = line }
        else if let table { lines.insert(contentsOf: [line, ""], at: table) }
        else { lines.insert(line, at: lines.last == "" ? lines.count - 1 : lines.count) }
        return lines.joined(separator: "\n")
    }
}
