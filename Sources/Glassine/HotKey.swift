import Carbon.HIToolbox

/// A shortcut that works while another app is in front. The Carbon call needs no accessibility permission.
@MainActor
final class HotKey {
    private var reference: EventHotKeyRef?
    private static var action: (() -> Void)?
    private static var installed = false

    var isRegistered: Bool { reference != nil }

    /// Option + backquote.
    func register(_ action: @escaping () -> Void) {
        HotKey.action = action
        guard reference == nil else { return }
        if !HotKey.installed {
            var type = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
            InstallEventHandler(GetApplicationEventTarget(), { _, _, _ in
                MainActor.assumeIsolated { HotKey.action?() }
                return noErr
            }, 1, &type, nil, nil)
            HotKey.installed = true
        }
        let id = EventHotKeyID(signature: OSType(0x474c5353), id: 1)
        RegisterEventHotKey(UInt32(kVK_ANSI_Grave), UInt32(optionKey), id, GetApplicationEventTarget(), 0, &reference)
    }

    func unregister() {
        if let reference { UnregisterEventHotKey(reference) }
        reference = nil
    }
}
