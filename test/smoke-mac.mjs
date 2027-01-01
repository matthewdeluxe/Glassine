// Runs the packaged macOS app: real pty, zsh, shell integration and the Mac shortcuts.
import { _electron } from 'playwright';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const data = realpathSync(mkdtempSync(join(tmpdir(), 'glassine-smoke-')));
const sub = join(data, 'folder with space');
mkdirSync(sub);
const arch = process.arch === 'arm64' ? 'mac-arm64' : 'mac';
// No locale, as when Finder starts the app. zsh is the default on a Mac, but the CI account logs in with bash.
const env = { ...process.env, SHELL: '/bin/zsh', TERM_USER_DATA: data, TERM_NO_CONFIRM: '1' };
for (const k of ['LANG', 'LC_ALL', 'LC_CTYPE']) delete env[k];
const app = await _electron.launch({ executablePath: resolve(`release/${arch}/Glassine.app/Contents/MacOS/Glassine`), env, colorScheme: 'dark' });
const page = await app.firstWindow();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => m.type() === 'error' && errors.push(m.text()));
const read = f => { try { return readFileSync(join(data, f), 'utf8'); } catch { return ''; } };
async function run(line, file) {
  await page.keyboard.type(`${line} > '${join(data, file)}'\n`);
  for (let i = 0; i < 100; i++) {
    if (read(file).endsWith('\n')) return read(file).trim();
    await page.waitForTimeout(100);
  }
  await page.screenshot({ path: 'smoke-failure.png' });
  throw new Error(`no output from: ${line}`);
}
const panes = () => page.locator('.tabview.active .pane');

await panes().first().waitFor();
await page.waitForTimeout(4000);
assert.equal(await page.locator('#title').textContent(), 'Glassine');
assert.equal(await page.locator('#titlebar .tab').count(), 1, 'the tab is in the title bar');
assert.equal(await run('echo $ZSH_NAME $TERM_PROGRAM $LANG', 'env'), 'zsh Glassine en_US.UTF-8');
assert.equal(await run('stty size', 'size'), '30 120', 'new window has the initial size');
// A split must start in the directory the first pane moved to (shell integration).
await page.keyboard.type(`cd '${sub}'\n`);
await page.waitForTimeout(1000);
await page.keyboard.press('Meta+D');
await page.waitForTimeout(3000);
assert.equal(await panes().count(), 2);
assert.equal(await run('pwd -P', 'cwd'), sub);
await page.keyboard.press('Meta+W');
await page.waitForTimeout(500);
assert.equal(await panes().count(), 1);
await page.keyboard.press('Meta+T');
await page.waitForTimeout(2000);
assert.equal(await page.locator('.tab').count(), 2);
const shot = async name => {
  const png = (await page.screenshot({ path: `${name}.png` })).toString('base64');
  console.log(`BEGIN ${name}\n${png.match(/.{1,200}/g).join('\n')}\nEND ${name}`);
};
await page.keyboard.type("clear; printf '\\ue0b0 \\uf09b \\ue725 -> != ===\\n'; ls -G /\n");
await page.waitForTimeout(1000);
await shot('smoke');
// The menu offers New Window.
await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find(i => i.label === 'File').submenu.items[0].click());
await page.waitForTimeout(3000);
assert.equal(app.windows().length, 2);
await app.windows()[1].close();
// Settings open in their own window, from the menu bar or Cmd+,.
const opened = app.waitForEvent('window');
await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items[0].submenu.items.find(i => i.label === 'Settings…').click());
const settings = await opened;
settings.on('pageerror', e => errors.push(e.message));
await settings.locator('#set-blur').selectOption('none');
await settings.waitForTimeout(1000);
assert.match(read('config.toml'), /^blur = "none"/m);
await settings.locator('#set-font_family option', { hasText: 'Menlo' }).waitFor({ state: 'attached', timeout: 15000 });
await settings.locator('#set-font_family').selectOption('Menlo');
await settings.waitForTimeout(1000);
assert.match(read('config.toml'), /^font_family = "Menlo"/m);
const opacity = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg'));
await settings.getByRole('slider', { name: 'Opacity' }).fill('0.5');
await settings.waitForTimeout(1000);
assert.match(await opacity(), /0\.5\)$/, 'the terminal follows the settings window');
await settings.getByRole('button', { name: 'Window', exact: true }).click();
await settings.getByRole('button', { name: 'Use current size' }).click();
await settings.waitForTimeout(1000);
assert.match(read('config.toml'), /^initial_cols = \d+/m);
await page.keyboard.press('Meta+,');
await page.waitForTimeout(1000);
assert.equal(app.windows().length, 2, 'Cmd+, reuses the settings window');
assert.equal(await page.locator('.settings').count(), 0);
const closed = settings.waitForEvent('close');
await settings.getByRole('button', { name: 'Done' }).click().catch(() => {});
await closed;
// What is really on screen, with red and green stripes behind the terminal: both must show through, and blur
// must smear them together. A screenshot of the page alone cannot tell.
await app.evaluate(async ({ BrowserWindow }) => {
  const terminal = BrowserWindow.getAllWindows()[0], b = terminal.getBounds();
  // Larger than the terminal, so that its rounded corners have stripes behind them too.
  globalThis.backdrop = new BrowserWindow({ x: b.x - 20, y: b.y - 20, width: b.width + 40, height: b.height + 40, frame: false, hasShadow: false });
  await globalThis.backdrop.loadURL('data:text/html,<body style="margin:0;height:100vh;background:repeating-linear-gradient(90deg,red 0 6px,lime 6px 12px)">');
  terminal.moveTop();
  terminal.focus();
});
async function behind(blur) {
  await page.evaluate(b => window.term.setSetting('blur', b), blur);
  await page.waitForTimeout(2000);
  const file = join(data, `screen-${blur}.png`);
  execFileSync('screencapture', ['-x', file]);
  const seen = await app.evaluate(({ BrowserWindow, nativeImage, screen }, file) => {
    const b = BrowserWindow.getAllWindows().find(w => w !== globalThis.backdrop).getBounds();
    const image = nativeImage.createFromPath(file), scale = image.getSize().width / screen.getPrimaryDisplay().size.width;
    // A short row of pixels in the empty part of the terminal.
    const row = image.crop({ x: Math.round((b.x + b.width / 2) * scale), y: Math.round((b.y + b.height * 0.75) * scale), width: 48, height: 1 }).toBitmap();
    const reds = [], greens = [];
    for (let i = 0; i < row.length; i += 4) { greens.push(row[i + 1]); reds.push(row[i + 2]); }
    const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
    // Just inside the window's rectangle but outside its rounded corner: nothing may blur the stripes there.
    const corner = image.crop({ x: Math.round((b.x + 1) * scale), y: Math.round((b.y + b.height - 2) * scale), width: 1, height: 1 }).toBitmap();
    return { red: mean(reds), green: mean(greens), contrast: Math.max(...reds) - Math.min(...reds), corner: [corner[2], corner[1]], png: image.resize({ width: 700 }).toPNG().toString('base64') };
  }, file);
  console.log(`blur ${blur}: red ${seen.red.toFixed(0)}, green ${seen.green.toFixed(0)}, stripe contrast ${seen.contrast}, corner ${seen.corner}`);
  console.log(`BEGIN screen-${blur}\n${seen.png.match(/.{1,200}/g).join('\n')}\nEND screen-${blur}`);
  return seen;
}
const clear = await behind('none'), blurred = await behind('acrylic');
assert.ok(clear.red > 40 && clear.contrast > 40, 'stripes show through without blur');
assert.ok(blurred.red > 40 && blurred.green > 40, 'what is behind still shows with blur on');
assert.ok(blurred.contrast < clear.contrast / 2, 'blur smears the stripes');
assert.ok(Math.min(...blurred.corner) < 40, 'the blur follows the rounded corners');
assert.deepEqual(errors, []);
await app.close();
console.log('mac smoke test passed');
