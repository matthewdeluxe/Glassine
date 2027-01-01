<p align="center"><img src="assets/icon.png" width="120" alt="Glassine icon"></p>

# Glassine

A terminal for Windows and macOS. Blur, tabs and split panes, PowerShell, Command Prompt and zsh, and a
Windows 11 style settings page. Built on Electron, xterm.js and node-pty (ConPTY).

**[Download the latest release](../../releases/latest)**

![Glassine with PowerShell and Command Prompt in split panes](docs/terminal.png)

| Settings | Command palette |
| --- | --- |
| ![Settings page](docs/settings.png) | ![Command palette](docs/palette.png) |

<sub>Screenshots come from an automated Windows build, so they show the window contents without blur or caption buttons.</sub>

## Features

- PowerShell 7, Windows PowerShell, Command Prompt, WSL distributions, Git Bash, and hosts from `~/.ssh/config`
- Tabs, split panes (resize, zoom, keyboard focus), and broadcast input
- Acrylic or Mica blur (Windows) or background blur (macOS), adjustable transparency, and a minimal title bar
- On macOS, tabs share the title bar and the terminal sits in a rounded panel
- Initial window size in columns and rows
- JetBrains Mono Nerd Font bundled, Catppuccin Mocha by default; your shell profile (Starship, oh-my-posh) loads as usual
- Command palette, scrollback search, global drop-down terminal
- Multi-line paste warning
- Administrator sessions open in their own window with a red title bar (command palette or right-click)
- Shell integration (PowerShell, CMD and zsh): new splits keep the working directory, jump between prompts, failed-command marks (PowerShell and zsh)
- Windows 11 style settings page (Ctrl+,) for theme, blur, opacity, font, window size and behavior, saved to a TOML file that also applies when edited by hand

## Install

Download the installer or zip from [Releases](../../releases/latest). The build is not code-signed, so Windows SmartScreen
shows a warning on first run. Blur needs Windows 11 22H2 or later.

### macOS

Download the `.dmg` for your Mac (`arm64` for Apple silicon, `x64` for Intel) and drag Glassine to Applications. The app is
not notarized by Apple, so the first launch is blocked:

1. Open Glassine once and dismiss the warning.
2. In **System Settings > Privacy & Security**, scroll down and choose **Open Anyway**.
3. Confirm with **Open**. Later launches are normal, until you install a newer version.

On macOS, use Cmd where the table below says Ctrl+Shift (Cmd+T, Cmd+W, Cmd+D, Cmd+F, Cmd+K), with Cmd+Shift for split
down (D), command palette (P), zoom (Enter), broadcast (I) and blur (U). Move between panes with Cmd+Option+Arrows, and use
Cmd+1–9 to pick a tab. Settings open in their own window from **Glassine > Settings…** (Cmd+,). Settings are in `~/Library/Application Support/Glassine/config.toml`.

## Shortcuts (Windows)

| Action | Keys |
| --- | --- |
| Command palette | Ctrl+Shift+P |
| New tab / close pane | Ctrl+Shift+T / Ctrl+Shift+W |
| Split right / down | Ctrl+Shift+D / Ctrl+Shift+E |
| Move between panes | Alt+Arrows |
| Zoom pane / broadcast | Ctrl+Shift+Z / Ctrl+Shift+B |
| Next tab / tab N | Ctrl+Tab / Ctrl+Alt+1–9 |
| Find | Ctrl+Shift+F |
| Previous / next prompt | Ctrl+Shift+Up / Down |
| Toggle blur | Ctrl+Shift+U |
| Settings | Ctrl+, |
| Drop-down terminal (global) | Alt+` |
| Open a link | Ctrl+Click |

Settings live in `%APPDATA%\Glassine\config.toml`. With `blur = "none"`, `opacity` fades the whole window, text included.

## Develop

Node 22 or later.

    npm ci
    npm start          # run from source
    npm test           # unit tests
    npm run e2e        # drives the app (Linux: xvfb-run -a npm run e2e)
    npm run dist:win   # installer and zip in release/
    npm run dist:mac   # disk images for both Mac architectures (on a Mac)

## Not yet

Session restore, font ligatures, inline images, code signing and auto-update.

Bundled font: JetBrains Mono Nerd Font, SIL Open Font License (`assets/fonts/OFL.txt`).
