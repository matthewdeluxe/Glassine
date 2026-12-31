// Runs the packaged Windows app: real ConPTY, PowerShell, Command Prompt and shell integration.
import { _electron } from 'playwright';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// Long form: the runner's TEMP is an 8.3 short path, which PowerShell reports expanded.
const data = realpathSync.native(mkdtempSync(join(tmpdir(), 'glassine-smoke-')));
const sub = join(data, 'folder with space');
mkdirSync(sub);
const app = await _electron.launch({ executablePath: resolve('release/win-unpacked/Glassine.exe'), env: { ...process.env, TERM_USER_DATA: data, TERM_NO_CONFIRM: '1' } });
const page = await app.firstWindow();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => m.type() === 'error' && errors.push(m.text()));
const read = f => { try { return readFileSync(join(data, f), 'utf8').replace(/^\uFEFF/, ''); } catch { return ''; } };
async function run(line, file) {
  await page.keyboard.type(`${line}\n`);
  for (let i = 0; i < 100; i++) {
    if (read(file).endsWith('\n')) return read(file).trim();
    await page.waitForTimeout(200);
  }
  await page.screenshot({ path: 'smoke-failure.png' });
  throw new Error(`no output from: ${line}`);
}
async function command(text) {
  await page.keyboard.press('Control+Shift+P');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(5000);
}
const ps = (expr, file) => run(`Set-Content -Encoding utf8 -LiteralPath '${join(data, file)}' -Value (${expr})`, file);

await page.locator('.pane').first().waitFor();
await page.waitForTimeout(8000);
// GitHub's Windows runners are elevated, so this run must be marked as such.
assert.equal(await page.locator('#title').textContent(), 'Glassine — Administrator');
assert.equal(await ps('"$($Host.UI.RawUI.WindowSize.Width)x$($Host.UI.RawUI.WindowSize.Height)"', 'size'), '120x30', 'initial window size');
for (const shell of ['New tab: PowerShell', 'New tab: Windows PowerShell']) {
  await command(shell);
  const tag = shell.length;
  assert.equal(await ps('$env:TERM_PROGRAM', `tp${tag}`), 'Glassine');
  // The user's profile (Starship) must still own the prompt inside our wrapper.
  if (process.env.EXPECT_STARSHIP) assert.equal(await ps("[string]($global:__tPrompt.ToString() -match 'starship')", `ss${tag}`), 'True', `${shell}: Starship prompt kept`);
  // A split must start in the directory the first pane moved to (shell integration).
  await page.keyboard.type(`Set-Location -LiteralPath '${sub}'\n`);
  await page.waitForTimeout(1500);
  await page.keyboard.press('Control+Shift+D');
  await page.waitForTimeout(6000);
  assert.equal((await ps('(Get-Location).Path', `cwd${tag}`)).toLowerCase(), sub.toLowerCase(), `${shell}: cwd inherited`);
}
await command('New tab: Command Prompt');
assert.equal(await run(`echo %TERM_PROGRAM%> "${join(data, 'cmd')}"`, 'cmd'), 'Glassine');
await page.keyboard.type(`cd /d "${sub}"\n`);
await page.waitForTimeout(1500);
await page.keyboard.press('Control+Shift+E');
await page.waitForTimeout(3000);
assert.equal((await run(`cd > "${join(data, 'cmdcwd')}"`, 'cmdcwd')).toLowerCase(), sub.toLowerCase());
// Settings screen: installed fonts are offered and a change reaches config.toml.
await page.keyboard.press('Control+,');
await page.locator('#set-font_family option', { hasText: 'Consolas' }).waitFor({ state: 'attached', timeout: 15000 });
await page.locator('#set-blur').selectOption('mica');
// Logged so a slow save on Windows shows up in the build output.
for (const size of [14, 13]) {
  const ms = await page.evaluate(async n => { const t = performance.now(); await window.term.setSetting('font_size', n); return Math.round(performance.now() - t); }, size);
  console.log(`saving a setting took ${ms} ms`);
  assert.ok(ms < 1000, `slow save: ${ms} ms`);
}
await page.locator('#set-font_family').selectOption('Consolas');
await page.waitForTimeout(1500);
assert.match(read('config.toml'), /^blur = "mica"/m);
assert.match(read('config.toml'), /^font_family = "Consolas"/m);
await page.screenshot({ path: 'smoke.png' });
await page.getByRole('button', { name: 'Done' }).click();
await page.keyboard.type('exit\n');
await page.waitForTimeout(1500);
assert.deepEqual(errors, []);
await app.close();
console.log('windows smoke test passed');
