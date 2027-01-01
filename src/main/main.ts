import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeTheme, screen, shell, type IpcMainEvent, type WebContents } from 'electron';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, watch, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir, userInfo } from 'node:os';
import * as pty from 'node-pty';
import { EDITABLE, loadConfig, setValue, TEMPLATE } from './config';
import { detectProfiles } from './profiles';
import { integrate, writeZshIntegration } from './shellint';
import type { Config, Init, Profile } from '../shared';

const APP_NAME = app.getName(); // productName in package.json
const mac = process.platform === 'darwin';
const win32 = process.platform === 'win32';
// Lets tests and portable installs keep settings somewhere else.
if (process.env.TERM_USER_DATA) app.setPath('userData', process.env.TERM_USER_DATA);

// Elevated instances are separate windows: their own single-instance lock and browser data, same settings file.
const system32 = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
const elevated = win32 && (() => {
  try { execFileSync(join(system32, 'fltmc.exe'), [], { stdio: 'ignore', windowsHide: true, timeout: 3000 }); return true; } catch { return false; }
})();
const configDir = app.getPath('userData');
if (elevated) app.setPath('userData', join(configDir, 'admin'));

function openAdminWindow() {
  const quote = (s: string) => `'${s.replace(/'/g, "''")}'`;
  const args = app.isPackaged ? '' : ` -ArgumentList ${quote(`"${app.getAppPath()}"`)}`;
  execFile(join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-Command', `Start-Process -FilePath ${quote(process.execPath)}${args} -Verb RunAs`],
    { windowsHide: true }, () => { /* the user declined the UAC prompt */ });
}

let config: Config, configError: string | undefined, profiles: Profile[];
let quick: BrowserWindow | undefined;
// macOS shows settings in a window of their own; elsewhere they are a page inside the terminal window.
let settingsWindow: BrowserWindow | undefined;
const terminalWindows = () => BrowserWindow.getAllWindows().filter(x => x !== settingsWindow);
let lastTerminal: BrowserWindow | undefined;
const paneCounts = new Map<number, number>();
interface Session { proc: pty.IPty; owner: WebContents; unacked: number; paused: boolean }
const sessions = new Map<number, Session>();
let nextId = 1;

const configPath = () => join(configDir, 'config.toml');
let zshDir: string | undefined;

let configText: string | undefined;
const readText = () => { try { return readFileSync(configPath(), 'utf8'); } catch { return ''; /* first run */ } };

function readConfig() {
  const text = configText = readText();
  ({ config, error: configError } = loadConfig(text, mac));
  // Apps started from Finder may lack SHELL; the account record has the login shell.
  const env = mac && !process.env.SHELL ? { ...process.env, SHELL: userInfo().shell ?? '/bin/zsh' } : process.env;
  profiles = detectProfiles(process.platform, env, homedir(), config);
}

const init = (quickWindow: boolean): Init => ({ appName: APP_NAME, platform: process.platform, config, profiles, quick: quickWindow, elevated, configError });

const macBlur: { setBlur(window: number, radius: number): number } | undefined = mac ? require(join(__dirname, 'blur.node')) : undefined;

/** Blur is drawn by the OS behind the page; without blur, plain transparency is a whole-window opacity on Windows. */
function applyEffects(w: BrowserWindow, blur = config.blur) {
  if (win32) {
    w.setBackgroundMaterial(blur === 'none' ? 'none' : blur);
    w.setOpacity(blur === 'none' ? Math.max(0.5, config.opacity) : 1);
  } else if (mac) {
    // The media source id is "window:<CoreGraphics window number>:0".
    macBlur!.setBlur(Number(w.getMediaSourceId().split(':')[1]), blur === 'none' ? 0 : 30);
  }
}

/** The blur material and native controls follow light or dark to match the terminal theme. */
function applyTheme() {
  const n = parseInt(config.theme.background.slice(1, 7), 16);
  nativeTheme.themeSource = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 140 ? 'light' : 'dark';
}

function createWindow(isQuick = false): BrowserWindow {
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const w = new BrowserWindow({
    width: isQuick ? area.width : 1000, height: isQuick ? Math.round(area.height * 0.45) : 640,
    ...(isQuick ? { x: area.x, y: area.y, frame: false, skipTaskbar: true, alwaysOnTop: true, show: false } : {}),
    minWidth: 400, minHeight: 240, title: APP_NAME,
    titleBarStyle: isQuick ? undefined : 'hidden',
    titleBarOverlay: !isQuick && !mac ? { color: '#00000000', symbolColor: config.theme.foreground, height: 32 } : undefined,
    backgroundColor: win32 || mac ? '#00000000' : config.theme.background,
    ...(mac ? { transparent: true, trafficLightPosition: { x: 12, y: 9 } } : {}),
    autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  (w as BrowserWindow & { isQuick?: boolean }).isQuick = isQuick;
  applyEffects(w);
  // A window that has never been on screen may not take the blur yet.
  if (mac) w.on('show', () => applyEffects(w));
  // The drop-down terminal has to appear over whichever Space or full-screen app is in front.
  if (mac && isQuick) w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  const wc = w.webContents, wcId = wc.id;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', e => e.preventDefault());
  w.on('focus', () => { lastTerminal = w; });
  w.on('close', e => {
    const n = paneCounts.get(wcId) ?? 0;
    if (config.confirm_close && n > 1 && !process.env.TERM_NO_CONFIRM) {
      const choice = dialog.showMessageBoxSync(w, { type: 'warning', buttons: ['Close', 'Cancel'], defaultId: 1, cancelId: 1, message: `Close ${n} terminal sessions?` });
      if (choice === 1) e.preventDefault();
    }
  });
  w.on('closed', () => {
    paneCounts.delete(wcId);
    for (const [id, s] of sessions) if (s.owner === wc) { sessions.delete(id); try { s.proc.kill(); } catch { /* already gone */ } }
    if (isQuick) quick = undefined;
    // A hidden quick terminal must not keep the app running unseen.
    else if (!terminalWindows().some(x => x !== quick)) quick?.destroy();
    if (lastTerminal === w) lastTerminal = undefined;
  });
  w.loadFile(join(__dirname, 'index.html'), { query: { quick: isQuick ? '1' : '0' } });
  return w;
}

function openSettingsWindow() {
  // The drop-down terminal floats above other windows and would cover the settings.
  quick?.hide();
  if (settingsWindow) { settingsWindow.show(); return settingsWindow.focus(); }
  const w = settingsWindow = new BrowserWindow({
    width: 780, height: 620, minWidth: 640, minHeight: 420, title: 'Settings', fullscreenable: false, show: false,
    webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', e => e.preventDefault());
  w.once('ready-to-show', () => w.show());
  w.on('closed', () => { settingsWindow = undefined; });
  w.loadFile(join(__dirname, 'index.html'), { query: { settings: '1' } });
}

function toggleQuick() {
  if (!quick) { quick = createWindow(true); quick.once('ready-to-show', () => quick?.show()); return; }
  if (quick.isVisible() && quick.isFocused()) {
    quick.hide();
    // With nothing else on screen, hand the keyboard back to the app that had it.
    if (mac && !BrowserWindow.getAllWindows().some(x => x !== quick && x.isVisible())) app.hide();
    return;
  }
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  quick.setBounds({ x: area.x, y: area.y, width: area.width, height: Math.round(area.height * 0.45) });
  quick.show(); quick.focus();
}

function registerHotkey() {
  globalShortcut.unregisterAll();
  if (!config.quick_hotkey) return;
  let ok = false;
  try { ok = globalShortcut.register(config.quick_hotkey, toggleQuick); } catch { /* invalid accelerator */ }
  if (!ok) configError = `Could not register the hotkey ${config.quick_hotkey}; another app may own it.`;
}

/** Applies an edited config file. Window-level work is redone only for the settings that changed. */
function reload() {
  // A save from the settings page is seen twice: directly, then by the file watcher.
  if (readText() === configText) return;
  const old = config;
  readConfig();
  if (config.quick_hotkey !== old.quick_hotkey) registerHotkey();
  const recolored = config.theme.background !== old.theme.background || config.theme.foreground !== old.theme.foreground;
  if (recolored) applyTheme();
  for (const w of BrowserWindow.getAllWindows()) {
    if (w === settingsWindow) { w.webContents.send('config', init(false)); continue; }
    const isQuick = !!(w as BrowserWindow & { isQuick?: boolean }).isQuick;
    if (recolored && win32 && !isQuick) w.setTitleBarOverlay({ color: '#00000000', symbolColor: config.theme.foreground, height: 32 });
    if (config.blur !== old.blur || config.opacity !== old.opacity) applyEffects(w);
    w.webContents.send('config', init(isQuick));
  }
}

const sessionFor = (e: IpcMainEvent, id: number) => { const s = sessions.get(id); return s?.owner === e.sender ? s : undefined; };
const isDir = (p?: string) => { try { return !!p && statSync(p).isDirectory(); } catch { return false; } };

ipcMain.handle('init', e => init(!!(BrowserWindow.fromWebContents(e.sender) as BrowserWindow & { isQuick?: boolean }).isQuick));

ipcMain.handle('spawn', (e, profileId: string, cols: number, rows: number, cwd?: string) => {
  const p = profiles.find(x => x.id === profileId) ?? profiles.find(x => x.name === config.default_profile) ?? profiles[0];
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  Object.assign(env, { TERM_PROGRAM: APP_NAME, COLORTERM: 'truecolor' });
  if (!win32) env.TERM = 'xterm-256color';
  // Finder starts apps without a locale, which breaks non-ASCII text in shells and prompts.
  if (mac && !env.LANG && !env.LC_ALL && !env.LC_CTYPE) env.LANG = 'en_US.UTF-8';
  const args = integrate(p, env, config.shell_integration, zshDir);
  try {
    const proc = pty.spawn(p.command, args, {
      name: 'xterm-256color', cols, rows, env,
      cwd: [cwd, p.cwd, homedir()].find(isDir),
      ...(win32 ? { useConptyDll: true } : {}),
    });
    const id = nextId++;
    const s: Session = { proc, owner: e.sender, unacked: 0, paused: false };
    sessions.set(id, s);
    proc.onData(data => {
      if (s.owner.isDestroyed()) return;
      s.unacked += data.length;
      // Flow control: stop reading when the renderer falls behind.
      if (!s.paused && s.unacked > 1_000_000) { s.paused = true; proc.pause(); }
      s.owner.send('data', id, data);
    });
    proc.onExit(({ exitCode }) => { sessions.delete(id); if (!s.owner.isDestroyed()) s.owner.send('exit', id, exitCode); });
    return { id, profile: p.id };
  } catch (err) {
    return { error: `Could not start ${p.name}: ${(err as Error).message}`, profile: p.id };
  }
});

ipcMain.on('write', (e, id: number, data: string) => sessionFor(e, id)?.proc.write(data));
ipcMain.on('resize', (e, id: number, cols: number, rows: number) => {
  if (cols > 0 && rows > 0) try { sessionFor(e, id)?.proc.resize(cols, rows); } catch { /* exited */ }
});
ipcMain.on('ack', (e, id: number, n: number) => {
  const s = sessionFor(e, id);
  if (!s) return;
  s.unacked = Math.max(0, s.unacked - n);
  if (s.paused && s.unacked < 250_000) { s.paused = false; s.proc.resume(); }
});
ipcMain.on('kill', (e, id: number) => { const s = sessionFor(e, id); if (s) { sessions.delete(id); try { s.proc.kill(); } catch { /* exited */ } } });
ipcMain.on('panes', (e, n: number) => paneCounts.set(e.sender.id, n));
ipcMain.on('copy', (_e, text: string) => clipboard.writeText(text));
ipcMain.handle('paste', () => clipboard.readText());
ipcMain.on('open-link', (_e, url: string) => { if (/^(https?|mailto):/i.test(url)) shell.openExternal(url); });
ipcMain.on('open-settings', () => shell.openPath(configPath()).then(err => { if (err) shell.showItemInFolder(configPath()); }));
ipcMain.handle('set-setting', (_e, key: string, value: unknown) => {
  if (!EDITABLE.includes(key) || typeof value !== typeof config[key as keyof Config]) return 'Unknown setting';
  try {
    const text = readFileSync(configPath(), 'utf8');
    const broken = loadConfig(text, mac).error;
    // Editing a file that does not parse could make it worse.
    if (broken && !broken.startsWith('config.toml: ignored')) return broken;
    writeFileSync(configPath(), setValue(text, key, value as string | number | boolean));
  } catch (err) {
    return `Could not save settings: ${(err as Error).message}`;
  }
  reload();
});
ipcMain.on('settings-window', () => { if (mac) openSettingsWindow(); });
// Dragging a slider in the settings window shows its effect in the terminals before it is saved.
ipcMain.on('preview', (e, key: string, value: unknown) => {
  if (e.sender !== settingsWindow?.webContents || !EDITABLE.includes(key)) return;
  for (const w of terminalWindows()) w.webContents.send('preview', key, value);
});
ipcMain.handle('terminal-size', async () => {
  const w = lastTerminal ?? terminalWindows().find(x => x !== quick);
  return w ? w.webContents.executeJavaScript('window.gridSize()') : undefined;
});
ipcMain.on('admin-window', () => { if (win32 && !elevated) openAdminWindow(); });
// The renderer knows the cell size, so it asks for the pixel difference that gives the wanted grid.
ipcMain.handle('grow-window', (e, dw: number, dh: number) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w || w === quick || w.isMaximized() || w.isFullScreen()) return false;
  const area = screen.getDisplayMatching(w.getBounds()).workArea;
  const [width, height] = w.getContentSize();
  w.setContentSize(Math.min(area.width, width + Math.ceil(dw)), Math.min(area.height, height + Math.ceil(dh)));
  w.center();
  return true;
});
ipcMain.on('close-window', e => BrowserWindow.fromWebContents(e.sender)?.close());
ipcMain.on('menu', (e, hasSelection: boolean) => {
  const act = (action: string, arg?: string) => () => e.sender.send('action', action, arg);
  Menu.buildFromTemplate([
    { label: 'Copy', enabled: hasSelection, click: act('copy') },
    { label: 'Paste', click: act('paste') },
    { type: 'separator' },
    { label: 'New Tab', submenu: profiles.map(p => ({ label: p.name, click: act('new_tab', p.id) })) },
    { label: 'Split Right', click: act('split_right') },
    { label: 'Split Down', click: act('split_down') },
    { label: 'Close Pane', click: act('close_pane') },
    { type: 'separator' },
    { label: 'Command Palette…', click: act('palette') },
    { label: 'Settings', click: act('settings') },
    ...(win32 && !elevated ? [{ label: 'New Administrator Window', click: openAdminWindow }] : []),
  ]).popup({ window: BrowserWindow.fromWebContents(e.sender)! });
});

/** The macOS menu bar. Terminal shortcuts are handled in the page first, so these never steal them. */
const macMenu = () => Menu.buildFromTemplate([
  { label: APP_NAME, submenu: [
    { role: 'about' },
    { type: 'separator' },
    { label: 'Settings…', accelerator: 'Cmd+,', click: openSettingsWindow },
    { type: 'separator' },
    { role: 'services' },
    { type: 'separator' },
    { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' },
    { type: 'separator' },
    { role: 'quit' },
  ] },
  { label: 'File', submenu: [
    { label: 'New Window', accelerator: 'Cmd+N', click: () => createWindow() },
    { role: 'close', label: 'Close Window', accelerator: 'Cmd+Shift+W' },
  ] },
  { role: 'editMenu' },
  { role: 'windowMenu' },
]);
const hasWindow = () => terminalWindows().some(x => x !== quick);

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { createWindow(); });
  app.whenReady().then(() => {
    mkdirSync(app.getPath('userData'), { recursive: true });
    mkdirSync(configDir, { recursive: true });
    if (!existsSync(configPath())) writeFileSync(configPath(), TEMPLATE);
    if (!win32) try { zshDir = writeZshIntegration(app.getPath('userData')); } catch { /* shells then start unintegrated */ }
    readConfig();
    Menu.setApplicationMenu(mac ? macMenu() : null);
    let timer: NodeJS.Timeout | undefined;
    watch(configDir, (_t, file) => {
      if (file && file !== 'config.toml') return;
      clearTimeout(timer); timer = setTimeout(reload, 200);
    });
    registerHotkey();
    applyTheme();
    createWindow();
    // The hidden drop-down terminal does not count: a Dock click must still open a window.
    app.on('activate', () => { if (!hasWindow()) createWindow(); });
  });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', () => { if (!mac) app.quit(); });
}
