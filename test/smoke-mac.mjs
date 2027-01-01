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
// What is really on screen: put a red window behind the terminal and read the pixels. Temporary probe.
try {
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0], b = w.getBounds();
    globalThis.backdrop = new BrowserWindow({ ...b, frame: false, backgroundColor: '#ff0000', hasShadow: false });
    setTimeout(() => { w.moveTop(); w.focus(); }, 500);
  });
  for (const material of [null, 'under-window', 'fullscreen-ui', 'hud', 'sidebar', 'under-page', 'menu', 'popover', 'header']) {
    await app.evaluate(({ BrowserWindow }, m) => BrowserWindow.getAllWindows().find(w => w !== globalThis.backdrop).setVibrancy(m), material);
    await page.waitForTimeout(1500);
    const file = join(data, `screen-${material}.png`);
    execFileSync('screencapture', ['-x', file]);
    const seen = await app.evaluate(({ BrowserWindow, nativeImage, screen }, file) => {
      const w = BrowserWindow.getAllWindows().find(w => w !== globalThis.backdrop), b = w.getBounds();
      const image = nativeImage.createFromPath(file), scale = image.getSize().width / screen.getPrimaryDisplay().size.width;
      const crop = image.crop({ x: Math.round((b.x + b.width / 2) * scale), y: Math.round((b.y + b.height * 0.75) * scale), width: 1, height: 1 });
      const [blue, green, red] = crop.toBitmap();
      return { rgb: [red, green, blue], png: image.resize({ width: 700 }).toPNG().toString('base64') };
    }, file);
    console.log(`PROBE ${material}: rgb ${seen.rgb}`);
    if (material === null || material === 'under-window') console.log(`BEGIN screen-${material}\n${seen.png.match(/.{1,200}/g).join('\n')}\nEND screen-${material}`);
  }
} catch (e) { console.log(`PROBE failed: ${e.message}`); }
assert.deepEqual(errors, []);
await app.close();
console.log('mac smoke test passed');
