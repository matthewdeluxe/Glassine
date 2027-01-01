import AppKit

struct Command {
    let title: String
    var keys = ""
    let run: () -> Void

    /// Every word typed must appear somewhere in the title.
    static func matching(_ query: String, in commands: [Command]) -> [Command] {
        let words = query.lowercased().split(separator: " ")
        return commands.filter { command in words.allSatisfy { command.title.lowercased().contains($0) } }
    }
}

/// A searchable list of commands over the terminal.
final class PaletteView: NSView, NSTextFieldDelegate, NSTableViewDataSource, NSTableViewDelegate {
    private let commands: [Command]
    private var shown: [Command]
    private let field = NSTextField()
    private let table = NSTableView()
    private let scroll = NSScrollView()
    var onClose: (() -> Void)?

    override var isFlipped: Bool { true }
    override var mouseDownCanMoveWindow: Bool { false }

    init(commands: [Command]) {
        self.commands = commands
        shown = commands
        super.init(frame: .zero)
        let theme = Preferences.shared.theme
        wantsLayer = true
        layer?.backgroundColor = NSColor(hex: theme.background).cgColor
        layer?.borderColor = NSColor(hex: theme.foreground, alpha: 0.18).cgColor
        layer?.borderWidth = 1
        layer?.cornerRadius = 10
        field.placeholderString = "Type a command or profile"
        field.isBordered = false
        field.drawsBackground = false
        field.focusRingType = .none
        field.font = .systemFont(ofSize: 15)
        field.delegate = self
        let column = NSTableColumn()
        column.resizingMask = .autoresizingMask
        table.addTableColumn(column)
        table.headerView = nil
        table.backgroundColor = .clear
        table.rowHeight = 26
        table.style = .inset
        table.refusesFirstResponder = true
        table.dataSource = self
        table.delegate = self
        table.target = self
        table.action = #selector(clicked)
        scroll.documentView = table
        scroll.drawsBackground = false
        scroll.hasVerticalScroller = true
        [field, scroll].forEach(addSubview)
        select(0)
    }
    required init?(coder: NSCoder) { fatalError() }

    override func layout() {
        super.layout()
        field.frame = NSRect(x: 14, y: 12, width: bounds.width - 28, height: 22)
        scroll.frame = NSRect(x: 1, y: 44, width: bounds.width - 2, height: bounds.height - 50)
        table.sizeLastColumnToFit()
    }

    func focus() { window?.makeFirstResponder(field) }

    private func select(_ row: Int) {
        guard !shown.isEmpty else { return }
        let row = min(max(0, row), shown.count - 1)
        table.selectRowIndexes([row], byExtendingSelection: false)
        table.scrollRowToVisible(row)
    }

    private func filter(_ query: String) {
        shown = Command.matching(query, in: commands)
        table.reloadData()
        select(0)
    }

    private func runSelected() {
        guard shown.indices.contains(table.selectedRow) else { return }
        let command = shown[table.selectedRow]
        onClose?()
        command.run()
    }

    /// Used by the automated test in place of typing.
    func run(matching query: String) {
        filter(query)
        runSelected()
    }

    @objc private func clicked() { if table.clickedRow >= 0 { runSelected() } }

    func controlTextDidChange(_ notification: Notification) { filter(field.stringValue) }

    func control(_ control: NSControl, textView: NSTextView, doCommandBy selector: Selector) -> Bool {
        switch selector {
        case #selector(NSResponder.moveUp(_:)): select(table.selectedRow - 1)
        case #selector(NSResponder.moveDown(_:)): select(table.selectedRow + 1)
        case #selector(NSResponder.insertNewline(_:)): runSelected()
        case #selector(NSResponder.cancelOperation(_:)): onClose?()
        default: return false
        }
        return true
    }

    func numberOfRows(in tableView: NSTableView) -> Int { shown.count }

    func tableView(_ tableView: NSTableView, viewFor tableColumn: NSTableColumn?, row: Int) -> NSView? {
        let foreground = NSColor(hex: Preferences.shared.theme.foreground)
        let cell = NSStackView()
        let title = NSTextField(labelWithString: shown[row].title)
        title.textColor = foreground
        title.lineBreakMode = .byTruncatingTail
        title.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        let keys = NSTextField(labelWithString: shown[row].keys)
        keys.textColor = foreground.withAlphaComponent(0.5)
        cell.addView(title, in: .leading)
        cell.addView(keys, in: .trailing)
        return cell
    }
}
