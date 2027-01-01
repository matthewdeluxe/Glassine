import type { Config, Init } from '../shared';
import { THEMES } from '../themes';

type Value = string | number | boolean;
type Size = { cols: number; rows: number };
export interface Host {
  state: () => Init;
  preview: (key: keyof Config, value: Value) => void;
  save: (key: keyof Config, value: Value) => void;
  openFile: () => void;
  currentSize: () => Size | undefined | Promise<Size | undefined>;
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

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

/** A Windows 11 style settings page: navigation on the left, one card per setting. */
export function settingsPanel(host: Host) {
  const state = host.state(), win = state.platform === 'win32';
  const element = el('div', 'settings');
  const nav = element.appendChild(el('nav'));
  const main = element.appendChild(el('main'));
  const syncs: (() => void)[] = [];
  const config = () => host.state().config;

  const pages: { button: HTMLButtonElement; body: HTMLElement }[] = [];
  let body!: HTMLElement;
  const page = (name: string) => {
    const button = nav.appendChild(el('button', '', name));
    const section = main.appendChild(el('section'));
    section.appendChild(el('h2', '', name));
    const entry = { button, body: section };
    pages.push(entry);
    button.onclick = () => pages.forEach(p => { p.body.hidden = p !== entry; p.button.classList.toggle('active', p === entry); });
    body = section;
  };
  const card = (title: string, description: string, key: keyof Config | '', control: HTMLElement) => {
    const c = body.appendChild(el('div', 'card'));
    const text = c.appendChild(el('div', 'text'));
    const label = text.appendChild(el('label', '', title));
    if (description) text.appendChild(el('small', '', description));
    if (key) { control.id = `set-${key}`; label.htmlFor = control.id; }
    c.appendChild(control);
  };

  const select = (title: string, description: string, key: keyof Config, options: [string, string][]) => {
    const s = el('select');
    const current = String(config()[key]);
    // Keep a hand-edited value selectable instead of silently showing another.
    if (!options.some(o => o[0] === current)) options = [[current, current], ...options];
    s.append(...options.map(([v, text]) => new Option(text, v)));
    // Show the choice at once; the saved file catches up.
    s.onchange = () => { host.preview(key, s.value); host.save(key, s.value); };
    syncs.push(() => { s.value = String(config()[key]); });
    card(title, description, key, s);
    return s;
  };
  const range = (title: string, description: string, key: keyof Config, min: number, max: number, step: number, show: (n: number) => string) => {
    const wrap = el('span', 'slider');
    const out = wrap.appendChild(el('output'));
    const input = wrap.appendChild(el('input'));
    Object.assign(input, { type: 'range', min: String(min), max: String(max), step: String(step) });
    input.setAttribute('aria-label', title);
    const paint = () => {
      out.textContent = show(Number(input.value));
      input.style.setProperty('--fill', `${(Number(input.value) - min) / (max - min) * 100}%`);
    };
    input.oninput = () => { paint(); host.preview(key, Number(input.value)); };
    input.onchange = () => host.save(key, Number(input.value));
    syncs.push(() => { input.value = String(config()[key]); paint(); });
    card(title, description, '', wrap);
  };
  const toggle = (title: string, description: string, key: keyof Config) => {
    const input = el('input', 'toggle');
    input.type = 'checkbox';
    input.setAttribute('role', 'switch');
    input.onchange = () => host.save(key, input.checked);
    syncs.push(() => { input.checked = config()[key] as boolean; });
    card(title, description, key, input);
  };
  const number = (key: 'initial_cols' | 'initial_rows', min: number, max: number) => {
    const input = el('input');
    Object.assign(input, { type: 'number', min: String(min), max: String(max), id: `set-${key}` });
    input.setAttribute('aria-label', key === 'initial_cols' ? 'Columns' : 'Rows');
    input.onchange = () => {
      const n = Math.round(Number(input.value));
      if (n >= min && n <= max) host.save(key, n); else input.value = String(config()[key]);
    };
    syncs.push(() => { if (document.activeElement !== input) input.value = String(config()[key]); });
    return input;
  };

  page('Appearance');
  const preview = body.appendChild(el('div', 'preview'));
  for (const [color, text] of [['green', '❯ '], ['foreground', 'git log --oneline  '], ['yellow', '# 0O 1lI -> != >=\n'], ['magenta', 'a6e7a10 '], ['foreground', 'Add a settings screen  '], ['blue', '~/src'], ['red', '  ✗ 1']])
    preview.appendChild(el('span', '', text)).dataset.color = color;
  preview.appendChild(el('i'));
  select('Color theme', '', 'theme_name', Object.keys(THEMES).map(n => [n, n]));
  if (win) select('Background blur', 'Windows 11 22H2 or later, with Transparency effects on', 'blur', [['acrylic', 'Acrylic (strong)'], ['mica', 'Mica (subtle)'], ['none', 'None']]);
  else if (state.platform === 'darwin') select('Background blur', '', 'blur', [['acrylic', 'On'], ['none', 'Off']]);
  range('Opacity', win ? 'With blur off, text fades too and it stops at 50%' : '', 'opacity', 0.3, 1, 0.05, n => `${Math.round(n * 100)}%`);
  const font = select('Font', 'Installed monospace fonts', 'font_family', [[BUNDLED, BUNDLED]]);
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
  range('Font size', '', 'font_size', 8, 32, 1, n => `${n} pt`);
  range('Line height', '', 'line_height', 1, 2, 0.05, n => n.toFixed(2));
  select('Cursor shape', '', 'cursor_style', [['bar', 'Bar'], ['block', 'Block'], ['underline', 'Underline']]);
  toggle('Blinking cursor', '', 'cursor_blink');

  page('Window');
  const size = el('span', 'size');
  const cols = number('initial_cols', 40, 400), rows = number('initial_rows', 10, 150);
  size.append(cols, el('span', '', '×'), rows);
  card('Initial window size', 'Columns × rows for new windows', '', size);
  const use = el('button', 'btn', 'Use current size');
  use.onclick = async () => { const s = await host.currentSize(); if (s) { host.save('initial_cols', s.cols); host.save('initial_rows', s.rows); } };
  card('Match this window', 'Copies the size of the focused pane', '', use);
  const hotkey = el('input');
  hotkey.spellcheck = false;
  hotkey.onchange = () => host.save('quick_hotkey', hotkey.value.trim());
  syncs.push(() => { if (document.activeElement !== hotkey) hotkey.value = config().quick_hotkey; });
  card('Drop-down terminal hotkey', 'Works system-wide. Leave empty to turn off', 'quick_hotkey', hotkey);

  page('Behavior');
  select('Default shell', '', 'default_profile', [['', 'Automatic'], ...state.profiles.map(p => [p.name, p.name] as [string, string])]);
  toggle('Copy on select', '', 'copy_on_select');
  toggle('Warn before multi-line paste', '', 'paste_warning');
  toggle('Confirm closing several sessions', '', 'confirm_close');
  toggle('Shell integration', 'Working directory and prompt marks, for new sessions', 'shell_integration');

  nav.appendChild(el('div', 'gap'));
  const file = nav.appendChild(el('button', '', 'Edit config.toml'));
  file.onclick = host.openFile;
  const done = nav.appendChild(el('button', '', 'Done'));
  done.onclick = host.close;
  element.onkeydown = e => { if (e.key === 'Escape') host.close(); };
  pages[0].button.click();

  syncs.push(() => {
    const c = config();
    Object.assign(preview.style, { fontFamily: `'${c.font_family.replace(/'/g, '')}', '${BUNDLED}', monospace`, fontSize: `${c.font_size}px`, lineHeight: String(c.line_height * 1.3) });
    preview.querySelectorAll('span').forEach(s => { s.style.color = c.theme[s.dataset.color!]; });
    preview.querySelector('i')!.className = c.cursor_style;
  });

  const update = () => syncs.forEach(s => s());
  update();
  return { element, update, focus: () => pages[0].button.focus() };
}
