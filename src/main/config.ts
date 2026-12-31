import { parse } from 'smol-toml';
import type { Config } from '../shared';

export const ACTIONS = ['new_tab', 'close_pane', 'split_right', 'split_down', 'focus_left', 'focus_right', 'focus_up', 'focus_down',
  'next_tab', 'prev_tab', 'zoom_pane', 'broadcast', 'search', 'palette', 'copy', 'paste', 'font_bigger', 'font_smaller', 'font_reset',
  'prompt_prev', 'prompt_next', 'toggle_blur', 'settings', 'clear'] as const;

export function defaultKeys(mac: boolean): Record<string, string> {
  const m = mac ? 'cmd' : 'ctrl+shift';
  return {
    new_tab: `${m}+t`, close_pane: `${m}+w`, split_right: `${m}+d`, split_down: mac ? 'cmd+shift+d' : 'ctrl+shift+e',
    focus_left: 'alt+left', focus_right: 'alt+right', focus_up: 'alt+up', focus_down: 'alt+down',
    next_tab: 'ctrl+tab', prev_tab: 'ctrl+shift+tab', zoom_pane: mac ? 'cmd+shift+enter' : 'ctrl+shift+z',
    broadcast: mac ? 'cmd+shift+i' : 'ctrl+shift+b', search: `${m}+f`, palette: mac ? 'cmd+shift+p' : 'ctrl+shift+p',
    copy: `${m}+c`, paste: mac ? 'cmd+v' : 'ctrl+v', font_bigger: mac ? 'cmd+=' : 'ctrl+=', font_smaller: mac ? 'cmd+-' : 'ctrl+-',
    font_reset: mac ? 'cmd+0' : 'ctrl+0', prompt_prev: `${m}+up`, prompt_next: `${m}+down`,
    toggle_blur: mac ? 'cmd+shift+u' : 'ctrl+shift+u', settings: mac ? 'cmd+,' : 'ctrl+,', clear: `${m}+k`,
  };
}

export function defaults(mac: boolean): Config {
  return {
    font_family: 'JetBrainsMono NFM', font_size: 13, scrollback: 10000,
    opacity: 0.75, blur: 'acrylic', default_profile: '', quick_hotkey: 'Alt+`',
    cursor_style: 'bar', copy_on_select: false, paste_warning: true, confirm_close: true, shell_integration: true, ssh_hosts: true,
    theme: { // Catppuccin Mocha
      background: '#1e1e2e', foreground: '#cdd6f4', cursor: '#f5e0dc', selectionBackground: '#585b70',
      black: '#45475a', red: '#f38ba8', green: '#a6e3a1', yellow: '#f9e2af', blue: '#89b4fa', magenta: '#f5c2e7', cyan: '#94e2d5', white: '#bac2de',
      brightBlack: '#585b70', brightRed: '#f38ba8', brightGreen: '#a6e3a1', brightYellow: '#f9e2af', brightBlue: '#89b4fa', brightMagenta: '#f5c2e7', brightCyan: '#94e2d5', brightWhite: '#a6adc8',
    },
    keys: defaultKeys(mac), profiles: [],
  };
}

/** Parses user TOML over the defaults. A value of the wrong type is ignored and reported. */
export function loadConfig(text: string, mac: boolean): { config: Config; error?: string } {
  const config = defaults(mac);
  let user: Record<string, unknown>;
  try { user = parse(text) as Record<string, unknown>; }
  catch (e) { return { config, error: `config.toml: ${(e as Error).message.split('\n')[0]}` }; }
  const bad: string[] = [];
  const out = config as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(user)) {
    const d = out[k];
    if (d === undefined) bad.push(k);
    else if (k === 'profiles') { if (Array.isArray(v)) out[k] = v; else bad.push(k); }
    else if (k === 'theme' || k === 'keys') {
      for (const [sk, sv] of Object.entries(v as object)) {
        if (typeof sv === 'string' && sk in (d as object)) (d as Record<string, string>)[sk] = sv; else bad.push(`${k}.${sk}`);
      }
    } else if (typeof v === typeof d) out[k] = v;
    else bad.push(k);
  }
  config.opacity = Math.min(1, Math.max(0.3, config.opacity));
  config.font_size = Math.min(48, Math.max(6, config.font_size));
  config.scrollback = Math.min(200000, Math.max(0, config.scrollback));
  if (!['bar', 'block', 'underline'].includes(config.cursor_style)) { bad.push('cursor_style'); config.cursor_style = 'bar'; }
  if (!['acrylic', 'mica', 'none'].includes(config.blur)) { bad.push('blur'); config.blur = 'acrylic'; }
  return { config, error: bad.length ? `config.toml: ignored ${bad.join(', ')}` : undefined };
}

export const TEMPLATE = `# Saved changes apply immediately. Remove the leading # to override a default.

# opacity = 0.75            # 0.3 to 1.0
# blur = "acrylic"          # "acrylic", "mica" or "none" (blur needs Windows 11 22H2 or later)
# font_family = "JetBrainsMono NFM"
# font_size = 13
# scrollback = 10000
# cursor_style = "bar"      # "bar", "block" or "underline"
# default_profile = ""      # a profile name, e.g. "PowerShell", "Command Prompt"
# quick_hotkey = "Alt+\`"    # global drop-down terminal; "" disables it
# copy_on_select = false
# paste_warning = true
# confirm_close = true
# shell_integration = true  # PowerShell and CMD: working directory and prompt marks
# ssh_hosts = true          # list hosts from ~/.ssh/config as profiles

# [theme]
# background = "#1e1e2e"
# foreground = "#cdd6f4"

# [keys]
# split_right = "ctrl+shift+d"

# [[profiles]]
# name = "Prod server"
# command = "ssh.exe"
# args = ["admin@prod.example.com"]
# color = "#e06c75"
`;
