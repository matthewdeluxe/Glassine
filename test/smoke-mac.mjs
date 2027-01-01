// Runs the packaged macOS app: real pty, zsh, shell integration and the Mac shortcuts.
import { _electron } from 'playwright';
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
await page.keyboard.press('Meta+,');
await page.locator('#set-blur').selectOption('none');
await page.waitForTimeout(1000);
assert.match(read('config.toml'), /^blur = "none"/m);
await page.getByRole('button', { name: 'Done' }).click();
assert.deepEqual(errors, []);
await app.close();
console.log('mac smoke test passed');
