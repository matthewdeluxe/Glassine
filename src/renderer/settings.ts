import type { Config, Init } from '../shared';
import { THEMES } from '../themes';

type Value = string | number | boolean;
export interface Host {
  state: () => Init;
  preview: (key: keyof Config, value: Value) => void;
  save: (key: keyof Config, value: Value) => void;
  openFile: () => void;
  close: () => void;
}

const BUNDLED = 'JetBrainsMono NFM';

/** Installed monospace families. Needs a user gesture, so it can come back with only the bundled font. */
async function monoFonts(): Promise<string[]> {
  try {
    const all = await (window as unknown as { queryLocalFonts(): Promise<{ family: string }[]> }).queryLocalFonts();
    const ctx = document.createElement('canvas').getContext('2d')!;
    const mono = [...new Set(all.map(f => f.family))].filter(f => {
      ctx.font = `20px "${f.replace(/"/g, '')}", serif`;
      return ctx.measureText('iiiiii').width === ctx.measureText('WWWWWW').width;
    });
    return [...new Set([BUNDLED, ...mono.sort()])];
  } catch { return [BUNDLED]; }
}

export function settingsPanel(host: Host): HTMLElement {
  const state = host.state(), c = state.config, win = state.platform === 'win32';
  const box = document.createElement('div');
  box.className = 'box settings';
  box.appendChild(document.createElement('h2')).textContent = 'Settings';
  const form = box.appendChild(document.createElement('div'));
  form.className = 'form';

  const section = (name: string) => { form.appendChild(document.createElement('h3')).textContent = name; };
  const row = <T extends HTMLElement>(label: string, key: keyof Config, control: T): T => {
    const l = form.appendChild(document.createElement('label'));
    l.textContent = label;
    control.id = `set-${key}`;
    l.htmlFor = control.id;
    form.appendChild(control);
    return control;
  };
  const select = (label: string, key: keyof Config, options: [string, string][]) => {
    const s = row(label, key, document.createElement('select'));
    const current = String(c[key]);
    // Keep a hand-edited value selectable instead of silently showing another.
    if (!options.some(o => o[0] === current)) options = [[current, current], ...options];
    s.append(...options.map(([v, text]) => new Option(text, v, false, v === current)));
    s.onchange = () => host.save(key, s.value);
    return s;
  };
  const range = (label: string, key: keyof Config, min: number, max: number, step: number, show: (n: number) => string) => {
    const wrap = document.createElement('span');
    const input = wrap.appendChild(document.createElement('input'));
    const out = wrap.appendChild(document.createElement('output'));
    Object.assign(input, { type: 'range', min: String(min), max: String(max), step: String(step), value: String(c[key]) });
    out.textContent = show(Number(input.value));
    row(label, key, wrap);
    input.setAttribute('aria-label', label);
    input.oninput = () => { out.textContent = show(Number(input.value)); host.preview(key, Number(input.value)); };
    input.onchange = () => host.save(key, Number(input.value));
  };
  const check = (label: string, key: keyof Config) => {
    const input = row(label, key, document.createElement('input'));
    input.type = 'checkbox';
    input.checked = c[key] as boolean;
    input.onchange = () => host.save(key, input.checked);
  };

  section('Appearance');
  select('Theme', 'theme_name', Object.keys(THEMES).map(n => [n, n]));
  if (win) select('Background blur', 'blur', [['acrylic', 'Acrylic (strong)'], ['mica', 'Mica (subtle)'], ['none', 'None']]);
  else if (state.platform === 'darwin') select('Background blur', 'blur', [['acrylic', 'On'], ['none', 'Off']]);
  range('Opacity', 'opacity', 0.3, 1, 0.05, n => `${Math.round(n * 100)}%`);
  if (win) {
    const hint = form.appendChild(document.createElement('p'));
    hint.textContent = 'With blur set to None, opacity fades the text too and stops at 50%. Acrylic and Mica need Windows 11 22H2 and "Transparency effects" turned on.';
  }
  const font = select('Font', 'font_family', [[BUNDLED, BUNDLED]]);
  let listed = false;
  const fill = async () => {
    if (listed) return;
    const names = await monoFonts();
    if (names.length < 2) return;
    listed = true;
    const current = font.value;
    font.replaceChildren(...[...new Set([current, ...names])].map(n => new Option(n, n, false, n === current)));
  };
  font.onfocus = fill;
  font.onpointerdown = fill;
  void fill();
  range('Font size', 'font_size', 8, 32, 1, n => `${n} pt`);
  range('Line height', 'line_height', 1, 2, 0.05, n => n.toFixed(2));
  select('Cursor', 'cursor_style', [['bar', 'Bar'], ['block', 'Block'], ['underline', 'Underline']]);
  check('Blinking cursor', 'cursor_blink');

  section('Behavior');
  select('Default shell', 'default_profile', [['', 'Automatic'], ...state.profiles.map(p => [p.name, p.name] as [string, string])]);
  const hotkey = row('Drop-down terminal hotkey', 'quick_hotkey', document.createElement('input'));
  hotkey.value = c.quick_hotkey;
  hotkey.spellcheck = false;
  hotkey.onchange = () => host.save('quick_hotkey', hotkey.value.trim());
  check('Copy on select', 'copy_on_select');
  check('Warn before multi-line paste', 'paste_warning');
  check('Confirm closing several sessions', 'confirm_close');
  check('Shell integration (new sessions)', 'shell_integration');

  const buttons = box.appendChild(document.createElement('div'));
  buttons.className = 'buttons';
  const file = buttons.appendChild(document.createElement('button'));
  file.textContent = 'Edit config.toml';
  file.onclick = host.openFile;
  const done = buttons.appendChild(document.createElement('button'));
  done.textContent = 'Done';
  done.onclick = host.close;
  box.onkeydown = e => { if (e.key === 'Escape') host.close(); };
  return box;
}
