import { Terminal, type IMarker } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { WebglAddon } from '@xterm/addon-webgl';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { layout, neighbor, panes as paneIds, remove, split, type Dir, type Node } from './layout';
import { settingsPanel } from './settings';
import type { Api } from '../main/preload';
import type { Config, Init, Profile } from '../shared';

declare global { interface Window { term: Api; gridSize: () => { cols: number; rows: number } } }
const api = window.term;
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;

interface Pane { key: number; id?: number; dead: boolean; term: Terminal; fit: FitAddon; search: SearchAddon; el: HTMLElement; profile: Profile; title: string; cwd?: string; prompts: IMarker[]; tab: Tab }
interface Tab { root: Node; focused: number; zoomed: boolean; broadcast: boolean; view: HTMLElement }

let state: Init;
const tabs: Tab[] = [];
let current: Tab;
const panes = new Map<number, Pane>();
const byPty = new Map<number, Pane>();
const early = new Map<number, string[]>(); // output that beat the spawn reply
let nextKey = 1, fontDelta = 0;

const focused = () => panes.get(current.focused)!;
window.gridSize = () => { const { cols, rows } = focused().term; return { cols, rows }; };

function toast(msg: string) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  setTimeout(() => (t.hidden = true), 6000);
}

const rgba = (hex: string, a: number) => {
  const m = /^#?([0-9a-f]{6})/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
};

const mix = (a: string, b: string, t: number) => {
  const [x, y] = [a, b].map(h => parseInt(h.slice(1, 7), 16));
  return '#' + [16, 8, 0].map(s => Math.round(((x >> s) & 255) * (1 - t) + ((y >> s) & 255) * t).toString(16).padStart(2, '0')).join('');
};

function theme() { return { ...state.config.theme, background: '#00000000' }; }
function fontFamily() { return `'${state.config.font_family.replace(/'/g, '')}', 'JetBrainsMono NFM', Consolas, monospace`; }

function applyStyle() {
  const c = state.config;
  // Windows without blur uses whole-window opacity (set by the main process), so paint solid here.
  const alpha = state.platform === 'linux' || (state.platform === 'win32' && c.blur === 'none') ? 1 : c.opacity;
  const root = document.documentElement.style;
  root.setProperty('--bg', rgba(c.theme.background, alpha));
  // The macOS window frame around the terminal: the background, a little toward the text colour.
  root.setProperty('--frame', rgba(mix(c.theme.background, c.theme.foreground, 0.13), alpha));
  root.setProperty('--solid', c.theme.background);
  root.setProperty('--fg', c.theme.foreground);
  root.setProperty('--accent', c.theme.cursor);
}

async function createPane(tab: Tab, profileId: string, cwd?: string): Promise<Pane> {
  const c = state.config;
  const profile = state.profiles.find(p => p.id === profileId)
    ?? state.profiles.find(p => p.name === c.default_profile) ?? state.profiles[0];
  const term = new Terminal({
    allowProposedApi: true, allowTransparency: true, cursorBlink: c.cursor_blink, lineHeight: c.line_height, cursorStyle: c.cursor_style, scrollback: c.scrollback,
    fontFamily: fontFamily(), fontSize: c.font_size + fontDelta, theme: theme(),
    ...(state.platform === 'win32' ? { windowsPty: { backend: 'conpty' as const, buildNumber: 22621 } } : {}),
    linkHandler: { activate: (e, url) => { if (e.ctrlKey || e.metaKey) api.openLink(url); } },
  });
  const el = document.createElement('div');
  el.className = 'pane';
  el.style.setProperty('--color', profile.color);
  const host = el.appendChild(document.createElement('div'));
  const p: Pane = { key: nextKey++, dead: false, term, fit: new FitAddon(), search: new SearchAddon(), el, profile, title: profile.name, cwd, prompts: [], tab };
  panes.set(p.key, p);
  tab.view.appendChild(el);
  term.loadAddon(p.fit);
  term.loadAddon(p.search);
  term.loadAddon(new WebLinksAddon((e, url) => { if (e.ctrlKey || e.metaKey) api.openLink(url); }));
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = '11';
  term.open(host);
  try { const gl = new WebglAddon(); gl.onContextLoss(() => gl.dispose()); term.loadAddon(gl); } catch { /* canvas fallback */ }
  p.search.onDidChangeResults(r => { if (current.focused === p.key) $('#count').textContent = r.resultCount ? `${r.resultIndex + 1}/${r.resultCount}` : 'none'; });

  term.onData(d => input(p, d));
  term.onResize(({ cols, rows }) => { if (p.id) api.resize(p.id, cols, rows); });
  term.onTitleChange(t => { p.title = t.slice(0, 200) || profile.name; renderTabs(); });
  term.onSelectionChange(() => { if (state.config.copy_on_select && term.hasSelection()) api.copy(term.getSelection()); });
  term.attachCustomKeyEventHandler(e => !handleKey(e));
  // Shell integration: 9;9 = working directory, 133 = prompt marks, 7 = cwd URL (bash/zsh).
  term.parser.registerOscHandler(9, d => { if (!d.startsWith('9;')) return false; p.cwd = d.slice(2).replace(/^"|"$/g, ''); renderTabs(); return true; });
  term.parser.registerOscHandler(7, d => { try { p.cwd = decodeURIComponent(new URL(d).pathname); renderTabs(); } catch { /* ignore */ } return true; });
  term.parser.registerOscHandler(133, d => {
    if (d.startsWith('A')) {
      const m = term.registerMarker(0);
      if (m) { p.prompts.push(m); m.onDispose(() => { p.prompts = p.prompts.filter(x => x !== m); }); }
    } else if (d.startsWith('D;') && d !== 'D;0') {
      const m = p.prompts[p.prompts.length - 1];
      if (m) term.registerDecoration({ marker: m })?.onRender(x => x.classList.add('failmark'));
    }
    return true;
  });
  el.addEventListener('mousedown', () => focusPane(p.key));
  el.addEventListener('contextmenu', e => { e.preventDefault(); focusPane(p.key); api.menu(term.hasSelection()); });
  return p;
}

async function start(p: Pane) {
  p.fit.fit();
  const r = await api.spawn(p.profile.id, p.term.cols, p.term.rows, p.cwd);
  if ('error' in r) { p.dead = true; p.term.write(`\x1b[31m${r.error}\x1b[0m\r\n`); return; }
  if (!panes.has(p.key)) { api.kill(r.id); return; } // closed while starting
  p.id = r.id;
  byPty.set(r.id, p);
  for (const d of early.get(r.id) ?? []) output(p, d);
  early.delete(r.id);
  api.resize(r.id, p.term.cols, p.term.rows);
}

function output(p: Pane, data: string) {
  p.term.write(data, () => api.ack(p.id!, data.length));
}

function input(from: Pane, data: string) {
  if (from.dead) { if (data === '\r') closePane(from.key); return; }
  // Terminal query replies also arrive here; never copy them to other panes.
  const targets = from.tab.broadcast && !data.startsWith('\x1b[') ? paneIds(from.tab.root).map(k => panes.get(k)!) : [from];
  for (const p of targets) if (p.id && !p.dead) api.write(p.id, data);
}

async function newTab(profileId = '', cwd?: string, initial = false) {
  const view = document.createElement('div');
  view.className = 'tabview';
  $('#stage').appendChild(view);
  const tab: Tab = { root: { pane: 0 }, focused: 0, zoomed: false, broadcast: false, view };
  const p = await createPane(tab, profileId, cwd);
  tab.root = { pane: p.key };
  tab.focused = p.key;
  tabs.push(tab);
  selectTab(tab);
  if (initial) await sizeToGrid(p);
  await start(p);
}

/** Resizes a new window so that its first terminal is the configured number of columns and rows. */
async function sizeToGrid(p: Pane) {
  const frame = () => new Promise(r => setTimeout(r, 80));
  await frame();
  for (let i = 0; i < 3; i++) {
    p.fit.fit();
    const box = p.el.querySelector('.xterm-screen')!.getBoundingClientRect();
    const dc = state.config.initial_cols - p.term.cols, dr = state.config.initial_rows - p.term.rows;
    if ((!dc && !dr) || !(await api.growWindow(dc * (box.width / p.term.cols), dr * (box.height / p.term.rows)))) return;
    await frame();
  }
}

async function splitPane(dir: Dir, profileId?: string) {
  const tab = current, from = focused();
  const p = await createPane(tab, profileId ?? from.profile.id, profileId ? undefined : from.cwd);
  tab.root = split(tab.root, from.key, dir, p.key);
  tab.zoomed = false;
  tab.focused = p.key;
  render();
  await start(p);
}

function closePane(key: number) {
  const p = panes.get(key);
  if (!p) return;
  const tab = p.tab;
  const order = paneIds(tab.root);
  if (p.id && !p.dead) api.kill(p.id);
  if (p.id) byPty.delete(p.id);
  p.term.dispose();
  p.el.remove();
  panes.delete(key);
  const root = remove(tab.root, key);
  if (!root) {
    const i = tabs.indexOf(tab);
    tabs.splice(i, 1);
    tab.view.remove();
    if (!tabs.length) { api.paneCount(0); api.closeWindow(); return; }
    if (tab === current) selectTab(tabs[Math.min(i, tabs.length - 1)]); else renderTabs();
  } else {
    tab.root = root;
    tab.zoomed = false;
    if (tab.focused === key) tab.focused = paneIds(root)[Math.max(0, order.indexOf(key) - 1)];
    if (tab === current) render();
  }
  api.paneCount(panes.size);
}

function selectTab(tab: Tab) {
  current = tab;
  for (const t of tabs) t.view.classList.toggle('active', t === tab);
  render();
}

function focusPane(key: number) {
  current.focused = key;
  for (const k of paneIds(current.root)) panes.get(k)!.el.classList.toggle('focused', k === key);
  // A deferred re-render must not take focus from the palette, paste dialog or find box.
  if ($('#overlay').hidden && !$('#search').contains(document.activeElement)) focused().term.focus();
  renderTabs();
}

/** A title set by the running program wins; otherwise the shell and the folder it is in. */
function tabLabel(p: Pane) {
  if (p.title !== p.profile.name || !p.cwd) return p.title;
  return `${p.title} ${p.cwd === state.home ? '~' : p.cwd.split('/').filter(Boolean).pop() ?? '/'}`;
}

function renderTabs() {
  const bar = $('#tabs');
  const was = bar.hidden;
  // On macOS the tabs are the title bar, so one tab shows too.
  const inTitlebar = document.body.classList.contains('mac');
  bar.hidden = !inTitlebar && tabs.length < 2;
  bar.replaceChildren(...tabs.map(t => {
    const p = panes.get(t.focused)!;
    const div = document.createElement('div');
    div.className = 'tab' + (t === current ? ' active' : '');
    div.style.setProperty('--color', p.profile.color);
    if (inTitlebar) div.appendChild(document.createElement('i')).textContent = '>_';
    const label = div.appendChild(document.createElement('span'));
    label.textContent = inTitlebar ? tabLabel(p) : p.title;
    const x = div.appendChild(document.createElement('button'));
    x.textContent = '×';
    x.onclick = e => { e.stopPropagation(); for (const k of paneIds(t.root)) closePane(k); };
    div.onmousedown = e => { if (e.button === 0 && e.target !== x) selectTab(t); };
    return div;
  }));
  if (was !== bar.hidden) requestAnimationFrame(fitAll);
  $('#badge').hidden = !current?.broadcast;
}

function render() {
  const tab = current;
  const { rects, dividers } = layout(tab.root);
  const many = rects.size > 1;
  tab.view.classList.toggle('split', many && !tab.zoomed);
  tab.view.classList.toggle('broadcast', tab.broadcast);
  tab.view.querySelectorAll('.divider').forEach(d => d.remove());
  const pct = (n: number) => `${n * 100}%`;
  for (const [key, r] of rects) {
    const el = panes.get(key)!.el;
    const zoom = tab.zoomed && key === tab.focused;
    el.hidden = tab.zoomed && !zoom;
    Object.assign(el.style, zoom ? { left: '0', top: '0', width: '100%', height: '100%' } : { left: pct(r.x), top: pct(r.y), width: pct(r.w), height: pct(r.h) });
  }
  if (!tab.zoomed) for (const { node, rect } of dividers) {
    const d = tab.view.appendChild(document.createElement('div'));
    d.className = `divider ${node.dir}`;
    Object.assign(d.style, node.dir === 'row'
      ? { left: pct(rect.x + rect.w * node.ratio), top: pct(rect.y), height: pct(rect.h) }
      : { top: pct(rect.y + rect.h * node.ratio), left: pct(rect.x), width: pct(rect.w) });
    d.onpointerdown = down => {
      down.preventDefault();
      d.setPointerCapture(down.pointerId);
      d.onpointermove = e => {
        const box = tab.view.getBoundingClientRect();
        const pos = node.dir === 'row' ? ((e.clientX - box.left) / box.width - rect.x) / rect.w : ((e.clientY - box.top) / box.height - rect.y) / rect.h;
        node.ratio = Math.min(0.9, Math.max(0.1, pos));
        const next = layout(tab.root);
        for (const [k, r] of next.rects) Object.assign(panes.get(k)!.el.style, { left: pct(r.x), top: pct(r.y), width: pct(r.w), height: pct(r.h) });
        fitAll();
      };
      d.onpointerup = () => render();
    };
  }
  api.paneCount(panes.size);
  renderTabs();
  requestAnimationFrame(() => { fitAll(); focusPane(tab.focused); });
}

function fitAll() {
  if (!current) return;
  for (const k of paneIds(current.root)) { const p = panes.get(k)!; if (!p.el.hidden) p.fit.fit(); }
}

async function paste(p = focused()) {
  const text = await api.paste();
  if (!text) return;
  const lines = text.replace(/[\r\n]+$/, '').split(/\r\n|\r|\n/).length;
  const risky = lines > 1 || /[\r\n]$/.test(text);
  if (state.config.paste_warning && risky) {
    const ok = await confirmBox(`Paste ${lines} line${lines > 1 ? 's' : ''}? A line break can run a command immediately.`, text.slice(0, 4000), 'Paste');
    p.term.focus();
    if (!ok) return;
  }
  p.term.paste(text);
}

function closeOverlay() { const o = $('#overlay'); o.hidden = true; o.replaceChildren(); o.onmousedown = null; o.classList.remove('page'); }

function confirmBox(message: string, preview: string, okLabel: string) {
  return new Promise<boolean>(resolve => {
    const o = $('#overlay');
    const box = document.createElement('div');
    box.className = 'box';
    box.appendChild(document.createElement('p')).textContent = message;
    box.appendChild(document.createElement('pre')).textContent = preview;
    const row = box.appendChild(document.createElement('div'));
    row.className = 'buttons';
    const done = (v: boolean) => { closeOverlay(); resolve(v); };
    const cancel = row.appendChild(document.createElement('button'));
    cancel.textContent = 'Cancel';
    cancel.onclick = () => done(false);
    const ok = row.appendChild(document.createElement('button'));
    ok.textContent = okLabel;
    ok.onclick = () => done(true);
    box.onkeydown = e => { if (e.key === 'Escape') done(false); };
    o.replaceChildren(box);
    o.hidden = false;
    cancel.focus();
  });
}

const LABELS: Record<string, string> = {
  split_right: 'Split right', split_down: 'Split down', close_pane: 'Close pane', zoom_pane: 'Zoom pane', broadcast: 'Broadcast input to all panes in tab',
  search: 'Find in scrollback', copy: 'Copy', paste: 'Paste', clear: 'Clear scrollback', prompt_prev: 'Previous prompt', prompt_next: 'Next prompt',
  font_bigger: 'Bigger font', font_smaller: 'Smaller font', font_reset: 'Reset font size', toggle_blur: 'Toggle background blur', settings: 'Settings',
};

function palette() {
  const items = [
    ...state.profiles.map(p => ({ label: `New tab: ${p.name}`, key: '', run: () => newTab(p.id) })),
    ...state.profiles.map(p => ({ label: `Split with: ${p.name}`, key: '', run: () => splitPane('row', p.id) })),
    ...(state.platform === 'win32' && !state.elevated ? [{ label: 'New administrator window', key: '', run: () => api.adminWindow() }] : []),
    ...Object.entries(LABELS).map(([a, label]) => ({ label, key: state.config.keys[a], run: () => action(a) })),
  ];
  const o = $('#overlay');
  const box = document.createElement('div');
  box.className = 'box';
  const q = box.appendChild(document.createElement('input'));
  q.placeholder = 'Type a command or profile';
  q.spellcheck = false;
  const list = box.appendChild(document.createElement('div'));
  list.className = 'list';
  let shown = items, sel = 0;
  const close = () => { closeOverlay(); focused().term.focus(); };
  const run = (i: number) => { const it = shown[i]; close(); it?.run(); };
  const draw = () => {
    const words = q.value.toLowerCase().split(/\s+/);
    shown = items.filter(i => words.every(w => i.label.toLowerCase().includes(w)));
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    list.replaceChildren(...shown.map((it, i) => {
      const d = document.createElement('div');
      d.className = 'item' + (i === sel ? ' sel' : '');
      d.appendChild(document.createElement('span')).textContent = it.label;
      d.appendChild(document.createElement('kbd')).textContent = it.key;
      d.onclick = () => run(i);
      return d;
    }));
    list.children[sel]?.scrollIntoView({ block: 'nearest' });
  };
  q.oninput = () => { sel = 0; draw(); };
  q.onkeydown = e => {
    if (e.key === 'Escape') close();
    else if (e.key === 'Enter') { e.preventDefault(); run(sel); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : shown.length - 1)) % (shown.length || 1); draw(); }
  };
  o.onmousedown = e => { if (e.target === o) close(); };
  o.replaceChildren(box);
  o.hidden = false;
  draw();
  q.focus();
}

const searchInput = () => $<HTMLInputElement>('#search input');
const searchOpts = { decorations: { matchBackground: '#665c2e', activeMatchBackground: '#b58900', matchOverviewRuler: '#665c2e', activeMatchColorOverviewRuler: '#b58900' } };
function openSearch() { $('#search').hidden = false; searchInput().focus(); searchInput().select(); }
function closeSearch() { $('#search').hidden = true; focused().search.clearDecorations(); focused().term.focus(); }

const loadFont = (family: string) =>
  Promise.all(['', 'bold ', 'italic ', 'italic bold '].map(style => document.fonts.load(`${style}13px '${family.replace(/'/g, '')}'`))).catch(() => {});

/** Applies the settings to open panes, touching only what changed: every assignment makes xterm redraw its glyphs. */
async function applyConfig() {
  applyStyle();
  panel?.update();
  await loadFont(state.config.font_family);
  const c = state.config;
  const wanted = {
    fontFamily: fontFamily(), fontSize: c.font_size + fontDelta, lineHeight: c.line_height, theme: theme(),
    cursorStyle: c.cursor_style, cursorBlink: c.cursor_blink, scrollback: c.scrollback,
  };
  let resized = false;
  for (const p of panes.values()) {
    const options = p.term.options as Record<string, unknown>;
    for (const [key, value] of Object.entries(wanted)) {
      if (JSON.stringify(options[key]) === JSON.stringify(value)) continue;
      options[key] = value;
      if (key === 'fontFamily') p.term.clearTextureAtlas();
      if (key === 'fontFamily' || key === 'fontSize' || key === 'lineHeight') resized = true;
    }
  }
  if (resized) fitAll();
}

async function saveSetting(key: keyof Config, value: string | number | boolean) {
  const error = await api.setSetting(key, value);
  if (error) toast(error);
}

let panel: ReturnType<typeof settingsPanel> | undefined;

function preview(key: string, value: string | number | boolean) {
  (state.config as unknown as Record<string, unknown>)[key] = value;
  void applyConfig();
}

function openSettings() {
  if (state.platform === 'darwin') return api.settingsWindow();
  const o = $('#overlay');
  const close = () => { panel = undefined; closeOverlay(); focused().term.focus(); };
  panel = settingsPanel({
    state: () => state,
    preview,
    save: saveSetting,
    openFile: () => api.openSettings(),
    currentSize: () => window.gridSize(),
    close,
  });
  o.replaceChildren(panel.element);
  o.classList.add('page');
  o.hidden = false;
  panel.focus();
}

function zoomFont(delta: number) {
  fontDelta = delta;
  for (const p of panes.values()) p.term.options.fontSize = state.config.font_size + fontDelta;
  fitAll();
}

function jumpPrompt(step: -1 | 1) {
  const { term, prompts } = focused();
  const top = term.buffer.active.viewportY;
  const lines = prompts.map(m => m.line).sort((a, b) => a - b);
  const line = step < 0 ? lines.filter(l => l < top).pop() : lines.find(l => l > top);
  if (line !== undefined) term.scrollToLine(line); else if (step > 0) term.scrollToBottom();
}

function action(name: string, arg?: string) {
  const p = focused();
  switch (name) {
    case 'new_tab': return void newTab(arg ?? '', arg ? undefined : p.cwd);
    case 'close_pane': return closePane(p.key);
    case 'split_right': return void splitPane('row');
    case 'split_down': return void splitPane('col');
    case 'focus_left': case 'focus_right': case 'focus_up': case 'focus_down': {
      const next = neighbor(current.root, p.key, name.slice(6) as 'left');
      if (next) { focusPane(next); if (current.zoomed) render(); }
      return;
    }
    case 'next_tab': case 'prev_tab':
      return selectTab(tabs[(tabs.indexOf(current) + (name === 'next_tab' ? 1 : tabs.length - 1)) % tabs.length]);
    case 'zoom_pane': current.zoomed = !current.zoomed && paneIds(current.root).length > 1; return render();
    case 'broadcast': current.broadcast = !current.broadcast; return render();
    case 'search': return openSearch();
    case 'palette': return palette();
    case 'copy': if (p.term.hasSelection()) { api.copy(p.term.getSelection()); p.term.clearSelection(); } return;
    case 'paste': return void paste(p);
    case 'clear': return p.term.clear();
    case 'font_bigger': return zoomFont(fontDelta + 1);
    case 'font_smaller': return zoomFont(Math.max(6 - state.config.font_size, fontDelta - 1));
    case 'font_reset': return zoomFont(0);
    case 'prompt_prev': return jumpPrompt(-1);
    case 'prompt_next': return jumpPrompt(1);
    case 'toggle_blur': return void saveSetting('blur', state.config.blur === 'none' ? 'acrylic' : 'none');
    case 'settings': return openSettings();
  }
}

const KEY_NAMES: Record<string, string> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
const CODE_NAMES: Record<string, string> = { Equal: '=', Minus: '-', Comma: ',', Backquote: '`' };

function combo(e: KeyboardEvent) {
  const key = KEY_NAMES[e.key] ?? CODE_NAMES[e.code] ?? (/^(Key|Digit)/.test(e.code) && (e.ctrlKey || e.altKey || e.metaKey) ? e.code.replace(/^(Key|Digit)/, '') : e.key);
  return [e.ctrlKey && 'ctrl', e.metaKey && 'cmd', e.altKey && 'alt', e.shiftKey && 'shift', key].filter(Boolean).join('+').toLowerCase();
}

/** Returns true when the event is an app shortcut and must not reach the shell. */
function handleKey(e: KeyboardEvent): boolean {
  if (e.type !== 'keydown' || !$('#overlay').hidden) return false;
  const c = combo(e);
  let name = Object.keys(state.config.keys).find(a => state.config.keys[a].toLowerCase() === c);
  // Windows habits: Ctrl+C copies when text is selected, Ctrl+Shift+V also pastes.
  if (!name && state.platform !== 'darwin') {
    if (c === 'ctrl+c' && focused().term.hasSelection()) name = 'copy';
    else if (c === 'ctrl+shift+v' || c === 'shift+insert') name = 'paste';
  }
  const tabNo = /^(?:ctrl\+alt|cmd)\+([1-9])$/.exec(c);
  if (!name && !tabNo) return false;
  // With one pane, leave Alt+arrows to the shell.
  if (name?.startsWith('focus_') && paneIds(current.root).length < 2) return false;
  e.preventDefault();
  e.stopPropagation();
  if (tabNo) { const t = tabs[Number(tabNo[1]) - 1]; if (t) selectTab(t); } else action(name!);
  return true;
}

/** The macOS settings window: the same settings page, filling a window without a terminal. */
async function settingsMain() {
  state = await api.init();
  document.title = 'Settings';
  document.body.classList.add('settingswin');
  applyStyle();
  await loadFont(state.config.font_family);
  const o = $('#overlay');
  panel = settingsPanel({
    state: () => state,
    preview: (key, value) => { preview(key, value); panel?.update(); api.preview(key, value); },
    save: saveSetting,
    openFile: () => api.openSettings(),
    currentSize: () => api.terminalSize(),
    close: () => api.closeWindow(),
  });
  o.replaceChildren(panel.element);
  o.classList.add('page');
  o.hidden = false;
  api.onConfig((next: Init) => {
    state = next;
    void applyConfig();
    if (next.configError) toast(next.configError);
  });
  window.addEventListener('keydown', e => { if (e.metaKey && e.code === 'KeyW') { e.preventDefault(); api.closeWindow(); } });
  panel.focus();
  if (state.configError) toast(state.configError);
}

async function main() {
  state = await api.init();
  document.title = state.elevated ? `${state.appName} — Administrator` : state.appName;
  $('#title').textContent = document.title;
  document.body.classList.toggle('admin', state.elevated);
  document.body.classList.toggle('quick', state.quick);
  if (state.platform === 'darwin' && !state.quick) {
    document.body.classList.add('mac');
    const add = document.createElement('button');
    add.id = 'newtab';
    add.textContent = '+';
    add.title = 'New tab';
    add.onclick = () => action('new_tab');
    $('#titlebar').append($('#tabs'), $('#badge'), add);
  }
  applyStyle();
  // xterm measures glyphs once, so the bundled font has to be ready first.
  await Promise.all(['', 'bold ', 'italic ', 'italic bold '].map(s => document.fonts.load(`${s}13px 'JetBrainsMono NFM'`)));

  api.onData((id: number, data: string) => {
    const p = byPty.get(id);
    if (p) output(p, data); else early.set(id, [...(early.get(id) ?? []), data]);
  });
  api.onExit((id: number, code: number) => {
    const p = byPty.get(id);
    if (!p) return;
    p.dead = true;
    if (code === 0) closePane(p.key);
    else p.term.write(`\r\n\x1b[33mProcess exited with code ${code}. Press Enter to close.\x1b[0m\r\n`);
  });
  api.onConfig((next: Init) => {
    state = next;
    void applyConfig();
    if (next.configError) toast(next.configError);
  });
  api.onAction(action);
  api.onPreview(preview);

  const q = searchInput();
  q.oninput = () => focused().search.findNext(q.value, { ...searchOpts, incremental: true });
  q.onkeydown = e => {
    if (e.key === 'Escape') closeSearch();
    else if (e.key === 'Enter') focused().search[e.shiftKey ? 'findNext' : 'findPrevious'](q.value, searchOpts);
  };
  // Shortcuts when focus is outside a terminal (terminals use their own key hook).
  window.addEventListener('keydown', e => { if (!(e.target as HTMLElement).closest('.xterm, #search, #overlay')) handleKey(e); });
  // Route the browser's paste through the multi-line check.
  window.addEventListener('paste', e => { if ((e.target as HTMLElement).closest('.xterm')) { e.preventDefault(); e.stopPropagation(); paste(); } }, true);
  new ResizeObserver(() => fitAll()).observe($('#stage'));

  await newTab('', undefined, !state.quick);
  if (state.configError) toast(state.configError);
}
if (new URLSearchParams(location.search).has('settings')) settingsMain(); else main();
