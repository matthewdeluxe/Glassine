<p align="center"><img src="assets/icon.png" width="128" alt="Glassine icon"></p>

# Glassine

A small terminal for macOS, with a translucent, blurred window. Written in Swift on
[SwiftTerm](https://github.com/migueldeicaza/SwiftTerm).

**[Download the latest release](../../releases/latest)**

![Glassine with three tabs and two split panes](docs/terminal.png)

| Settings | Light theme |
| --- | --- |
| ![Settings window](docs/settings.png) | ![Catppuccin Latte](docs/latte.png) |

<sub>Screenshots are taken automatically by the build.</sub>

## Features

- Blur and adjustable opacity, each optional
- Tabs in the title bar, and split panes with resize and zoom
- Drop-down terminal from any app with Option+`
- Command palette, and profiles for the hosts in `~/.ssh/config` or your own commands
- A warning before pasting several lines
- Settings window, backed by a `config.toml` that also applies when edited by hand
- JetBrains Mono Nerd Font included; Catppuccin Mocha by default, with Macchiato, Frappé and Latte
- Your login shell as usual, including Starship and oh-my-posh
- GPU text drawing with Metal

## Install

Needs macOS 13 or later, on Apple silicon or Intel. Open the `.dmg` and drag Glassine to Applications. The app is not
notarized by Apple, so the first launch is blocked:

1. Open Glassine once and dismiss the warning.
2. In **System Settings > Privacy & Security**, scroll down and choose **Open Anyway**.
3. Confirm with **Open**. Later launches are normal, until you install a newer version.

## Shortcuts

| Action | Keys |
| --- | --- |
| New window / new tab | Cmd+N / Cmd+T |
| Split right / down | Cmd+D / Cmd+Shift+D |
| Move between panes | Cmd+Option+Arrows |
| Command palette | Cmd+Shift+P |
| Zoom pane | Cmd+Shift+Return |
| Close pane or tab | Cmd+W |
| Next tab / tab N | Ctrl+Tab / Cmd+1–9 |
| Find | Cmd+F |
| Clear | Cmd+K |
| Toggle blur | Cmd+Shift+U |
| Settings | Cmd+, |
| Drop-down terminal (from any app) | Option+` |

Settings live in `~/Library/Application Support/Glassine/config.toml`.

## Windows

Windows is no longer developed. The last Windows build is [0.5.0](../../releases/tag/v0.5.0), and its source is at the
[`v0.5.0` tag](../../tree/v0.5.0).

## Build

Needs Xcode 26 or later.

    scripts/bundle.sh    # build/Glassine.app and a disk image

Bundled font: JetBrains Mono Nerd Font, SIL Open Font License (`assets/fonts/OFL.txt`).
