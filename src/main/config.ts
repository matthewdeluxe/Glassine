import { parse } from 'smol-toml';
import type { Config } from '../shared';
import { THEMES } from '../themes';

export const ACTIONS = ['new_tab', 'close_pane', 'split_right', 'split_down', 'focus_left', 'focus_right', 'focus_up', 'focus_down',
  'next_tab', 'prev_tab', 'zoom_pane', 'broadcast', 'search', 'palette', 'copy', 'paste', 'font_bigger', 'font_smaller', 'font_reset',
  'prompt_prev', 'prompt_next', 'toggle_blur', 'settings', 'clear'] as const;

export function defaultKeys(mac: boolean): Record<string, string> {
  const m = mac ? 'cmd' : 'ctrl+shift';
  return {
    new_tab: `${m}+t`, close_pane: `${m}+w`, split_right: `${m}+d`, split_down: mac ? 'cmd+shift+d' : 'ctrl+shift+e',
    // On macOS, Option+arrows move by word in the shell, so pane focus also takes Cmd.
    focus_left: mac ? 'cmd+alt+left' : 'alt+left', focus_right: mac ? 'cmd+alt+right' : 'alt+right',
    focus_up: mac ? 'cmd+alt+up' : 'alt+up', focus_down: mac ? 'cmd+alt+down' : 'alt+down',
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
    line_height: 1, cursor_style: 'bar', cursor_blink: true, initial_cols: 120, initial_rows: 30, copy_on_select: false, paste_warning: true, confirm_close: true, shell_integration: true, ssh_hosts: true,
    theme_name: 'Catppuccin Mocha', theme: { ...THEMES['Catppuccin Mocha'] },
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
  // The preset goes in first so that [theme] entries override it.
  if (typeof user.theme_name === 'string') {
    if (Object.hasOwn(THEMES, user.theme_name)) config.theme = { ...THEMES[user.theme_name] };
    else { bad.push('theme_name'); delete user.theme_name; }
  }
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
  config.line_height = Math.min(2, Math.max(1, config.line_height));
  config.initial_cols = Math.round(Math.min(400, Math.max(40, config.initial_cols)));
  config.initial_rows = Math.round(Math.min(150, Math.max(10, config.initial_rows)));
  config.scrollback = Math.min(200000, Math.max(0, config.scrollback));
  if (!['bar', 'block', 'underline'].includes(config.cursor_style)) { bad.push('cursor_style'); config.cursor_style = 'bar'; }
  if (!['acrylic', 'mica', 'none'].includes(config.blur)) { bad.push('blur'); config.blur = 'acrylic'; }
  return { config, error: bad.length ? `config.toml: ignored ${bad.join(', ')}` : undefined };
}

export const TEMPLATE = `# Saved changes apply immediately. Remove the leading # to override a default.

# opacity = 0.75            # 0.3 to 1.0
# blur = "acrylic"          # "acrylic", "mica" or "none" (macOS: any but "none" blurs; Windows needs 11 22H2)
# font_family = "JetBrainsMono NFM"
# font_size = 13
# line_height = 1.0         # 1.0 to 2.0
# theme_name = "Catppuccin Mocha"  # or Macchiato, Frappé, Latte
# cursor_blink = true
# initial_cols = 120        # size of a new window, in characters
# initial_rows = 30
# scrollback = 10000
# cursor_style = "bar"      # "bar", "block" or "underline"
# default_profile = ""      # a profile name, e.g. "PowerShell", "Command Prompt"
# quick_hotkey = "Alt+\`"    # global drop-down terminal; "" disables it
# copy_on_select = false
# paste_warning = true
# confirm_close = true
# shell_integration = true  # PowerShell, CMD and zsh: working directory and prompt marks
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

/** Settings the settings screen may write. */
export const EDITABLE = ['font_family', 'font_size', 'line_height', 'theme_name', 'initial_cols', 'initial_rows', 'opacity', 'blur', 'cursor_style', 'cursor_blink',
  'default_profile', 'quick_hotkey', 'copy_on_select', 'paste_warning', 'confirm_close', 'shell_integration'];

/** Sets one top-level key, keeping the rest of the file (comments included) as it was. */
export function setValue(text: string, key: string, value: string | number | boolean): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const table = lines.findIndex(l => /^\s*\[/.test(l));
  const top = table < 0 ? lines.length : table;
  const find = (re: RegExp) => lines.slice(0, top).findIndex(l => re.test(l));
  let at = find(new RegExp(`^\\s*${key}\\s*=`));
  if (at < 0) at = find(new RegExp(`^\\s*#\\s*${key}\\s*=`));
  const comment = at < 0 ? '' : /\s+#[^"']*$/.exec(lines[at].replace(/^\s*#/, ''))?.[0] ?? '';
  const line = `${key} = ${JSON.stringify(value)}${comment}`;
  if (at >= 0) lines[at] = line;
  else if (table >= 0) lines.splice(table, 0, line, '');
  else lines.splice(lines[lines.length - 1] === '' ? lines.length - 1 : lines.length, 0, line);
  return lines.join(eol);
}
