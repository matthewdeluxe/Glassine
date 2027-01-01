import AppKit

// The background blur that iTerm2 and WezTerm use. Apple's own vibrancy materials hide what is behind the
// window almost completely. Both functions are private: fine for a downloaded app, not for the App Store.
@_silgen_name("CGSMainConnectionID")
private func CGSMainConnectionID() -> Int32

@_silgen_name("CGSSetWindowBackgroundBlurRadius")
private func CGSSetWindowBackgroundBlurRadius(_ connection: Int32, _ window: UInt32, _ radius: Int32) -> Int32

enum WindowBlur {
    static func set(_ window: NSWindow, radius: Int32) {
        guard window.windowNumber > 0 else { return }
        _ = CGSSetWindowBackgroundBlurRadius(CGSMainConnectionID(), UInt32(window.windowNumber), radius)
    }
}
