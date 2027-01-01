import AppKit
import SwiftTerm

struct Theme {
    let name: String
    var background, foreground, cursor, selection: UInt32
    /// The sixteen ANSI colours.
    var ansi: [UInt32]

    private static func catppuccin(_ name: String, base: UInt32, text: UInt32, rose: UInt32, s1: UInt32, s2: UInt32,
                                   red: UInt32, green: UInt32, yellow: UInt32, blue: UInt32, pink: UInt32, teal: UInt32,
                                   sub1: UInt32, sub0: UInt32) -> Theme {
        Theme(name: name, background: base, foreground: text, cursor: rose, selection: s2,
              ansi: [s1, red, green, yellow, blue, pink, teal, sub1, s2, red, green, yellow, blue, pink, teal, sub0])
    }

    static let all: [Theme] = [
        catppuccin("Catppuccin Mocha", base: 0x1e1e2e, text: 0xcdd6f4, rose: 0xf5e0dc, s1: 0x45475a, s2: 0x585b70, red: 0xf38ba8, green: 0xa6e3a1, yellow: 0xf9e2af, blue: 0x89b4fa, pink: 0xf5c2e7, teal: 0x94e2d5, sub1: 0xbac2de, sub0: 0xa6adc8),
        catppuccin("Catppuccin Macchiato", base: 0x24273a, text: 0xcad3f5, rose: 0xf4dbd6, s1: 0x494d64, s2: 0x5b6078, red: 0xed8796, green: 0xa6da95, yellow: 0xeed49f, blue: 0x8aadf4, pink: 0xf5bde6, teal: 0x8bd5ca, sub1: 0xb8c0e0, sub0: 0xa5adcb),
        catppuccin("Catppuccin Frappé", base: 0x303446, text: 0xc6d0f5, rose: 0xf2d5cf, s1: 0x51576d, s2: 0x626880, red: 0xe78284, green: 0xa6d189, yellow: 0xe5c890, blue: 0x8caaee, pink: 0xf4b8e4, teal: 0x81c8be, sub1: 0xb5bfe2, sub0: 0xa5adce),
        Theme(name: "Catppuccin Latte", background: 0xeff1f5, foreground: 0x4c4f69, cursor: 0xdc8a78, selection: 0xacb0be,
              ansi: [0x5c5f77, 0xd20f39, 0x40a02b, 0xdf8e1d, 0x1e66f5, 0xea76cb, 0x179299, 0xacb0be,
                     0x6c6f85, 0xd20f39, 0x40a02b, 0xdf8e1d, 0x1e66f5, 0xea76cb, 0x179299, 0xbcc0cc]),
    ]

    private static let ansiNames = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white", "brightBlack", "brightRed",
                                    "brightGreen", "brightYellow", "brightBlue", "brightMagenta", "brightCyan", "brightWhite"]

    /// With `#rrggbb` colours from the `[theme]` table of `config.toml`.
    func overriding(_ colours: [String: String]) -> Theme {
        var theme = self
        for (key, text) in colours {
            guard text.count == 7, text.hasPrefix("#"), let value = UInt32(text.dropFirst(), radix: 16) else { continue }
            switch key {
            case "background": theme.background = value
            case "foreground": theme.foreground = value
            case "cursor": theme.cursor = value
            case "selectionBackground": theme.selection = value
            default: if let index = Theme.ansiNames.firstIndex(of: key) { theme.ansi[index] = value }
            }
        }
        return theme
    }

    static func named(_ name: String) -> Theme { all.first { $0.name == name } ?? all[0] }

    var isLight: Bool { name == "Catppuccin Latte" }
    var palette: [SwiftTerm.Color] {
        ansi.map { SwiftTerm.Color(red: UInt16(($0 >> 16) & 255) * 257, green: UInt16(($0 >> 8) & 255) * 257, blue: UInt16($0 & 255) * 257) }
    }
}

extension NSColor {
    convenience init(hex: UInt32, alpha: CGFloat = 1) {
        self.init(srgbRed: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255,
                  blue: CGFloat(hex & 255) / 255, alpha: alpha)
    }
}
