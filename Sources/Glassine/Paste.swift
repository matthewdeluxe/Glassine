import AppKit
import SwiftTerm

enum PasteCheck {
    /// The number of lines, when pasting the text could run a command at once; otherwise nil.
    static func riskyLines(_ text: String) -> Int? {
        let unified = text.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
        var lines = unified.split(separator: "\n", omittingEmptySubsequences: false)
        while lines.last?.isEmpty == true { lines.removeLast() }
        guard lines.count > 1 || unified.hasSuffix("\n") else { return nil }
        return max(1, lines.count)
    }

    /// Asks before a risky paste. The automated test replaces this.
    @MainActor static var confirm: (_ text: String, _ lines: Int) -> Bool = { text, lines in
        let alert = NSAlert()
        alert.messageText = "Paste \(lines) line\(lines > 1 ? "s" : "")?"
        alert.informativeText = "A line break can run a command immediately."
        let preview = NSTextView.scrollableTextView()
        preview.frame = NSRect(x: 0, y: 0, width: 420, height: 160)
        if let view = preview.documentView as? NSTextView {
            view.string = String(text.prefix(4000))
            view.font = .monospacedSystemFont(ofSize: 11, weight: .regular)
            view.isEditable = false
        }
        alert.accessoryView = preview
        alert.addButton(withTitle: "Paste")
        alert.addButton(withTitle: "Cancel")
        return alert.runModal() == .alertFirstButtonReturn
    }
}

/// The terminal view, with the warning on paste.
final class PaneView: LocalProcessTerminalView {
    override func paste(_ sender: Any) {
        if Preferences.shared.pasteWarning, let text = NSPasteboard.general.string(forType: .string),
           let lines = PasteCheck.riskyLines(text), !PasteCheck.confirm(text, lines) { return }
        super.paste(sender)
    }
}
