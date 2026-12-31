// Drives the real app (run under xvfb-run on Linux).
import { _electron } from 'playwright';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const data = mkdtempSync(join(tmpdir(), 'glassine-e2e-'));
const app = await _electron.launch({ args: ['.', '--no-sandbox'], env: { ...process.env, SHELL: '/bin/bash', TERM_USER_DATA: data, TERM_NO_CONFIRM: '1' } });
const page = await app.firstWindow();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => m.type() === 'error' && errors.push(m.text()));
const shot = n => process.env.SHOTS && page.screenshot({ path: join(process.env.SHOTS, n) });
const panes = () => page.locator('.tabview.active .pane');
// The WebGL renderer draws to a canvas, so shell output is checked through files the shell writes.
const { readFile } = await import('node:fs/promises');
async function run(cmd, file) {
  await page.keyboard.type(`${cmd} > ${join(data, file)}\n`);
  for (let i = 0; i < 50; i++) {
    const t = await readFile(join(data, file), 'utf8').catch(() => '');
    if (t.endsWith('\n')) return t.trim();
    await page.waitForTimeout(100);
  }
  throw new Error(`no output from ${cmd}`);
}

await panes().first().waitFor();
await page.waitForTimeout(1500);
assert.equal(await page.locator('#title').textContent(), 'Glassine');
assert.ok(await page.evaluate(() => document.fonts.check("13px 'JetBrainsMono NFM'")), 'font loaded');
assert.equal(await run('echo $TERM_PROGRAM', 'a'), 'Glassine');
assert.equal(await run('stty size', 'size'), '30 120', 'new window has the initial size');
assert.equal(await page.locator('#tabs').isVisible(), false);

await page.keyboard.press('Control+Shift+D');
await page.waitForTimeout(700);
await page.keyboard.press('Control+Shift+E');
await page.waitForTimeout(700);
assert.equal(await panes().count(), 3);

await page.keyboard.press('Control+Shift+B');
await page.keyboard.type(`echo x >> ${join(data, 'all')}\n`);
await page.waitForTimeout(800);
assert.equal((await readFile(join(data, 'all'), 'utf8')).trim().split('\n').length, 3, 'broadcast reaches every pane');
await page.keyboard.press('Control+Shift+B');

await page.keyboard.type("printf '\\033]0;a title\\007'; printf '\\ue0b0 \\uf09b \\ue725 -> != ===\\n'; ls --color=always /\n");
await page.waitForTimeout(500);
await shot('panes.png');

// Multi-line paste asks first, and Cancel sends nothing.
await app.evaluate(({ clipboard }, f) => clipboard.writeText(`echo a >> ${f}\necho b >> ${f}\n`), join(data, 'paste'));
await page.keyboard.press('Control+V');
await page.locator('.box pre').waitFor();
await shot('paste.png');
await page.getByRole('button', { name: 'Cancel' }).click();
await page.waitForTimeout(500);
await assert.rejects(readFile(join(data, 'paste')));
await page.keyboard.press('Control+V');
await page.getByRole('button', { name: 'Paste' }).click();
await page.keyboard.press('Enter');
await page.waitForTimeout(700);
assert.equal(await readFile(join(data, 'paste'), 'utf8'), 'a\nb\n');

await page.keyboard.press('Control+Shift+Z');
await page.waitForTimeout(300);
assert.equal(await page.locator('.tabview.active .pane:visible').count(), 1);
await page.keyboard.press('Control+Shift+Z');

await page.keyboard.press('Control+Shift+P');
await page.keyboard.type('new tab');
await shot('palette.png');
await page.keyboard.press('Enter');
await page.waitForTimeout(800);
assert.equal(await page.locator('.tab').count(), 2);
await page.keyboard.type('echo findme-123\n');
await page.keyboard.press('Control+Shift+F');
await page.keyboard.type('findme');
await page.waitForTimeout(400);
assert.match(await page.locator('#count').textContent(), /\/[1-9]/);
await shot('search.png');
await page.keyboard.press('Escape');

// exit closes the tab; Ctrl+Shift+W closes panes.
await page.keyboard.type('exit\n');
await page.waitForTimeout(800);
assert.equal(await panes().count(), 3);
await page.keyboard.press('Control+Shift+W');
await page.waitForTimeout(400);
assert.equal(await panes().count(), 2);

// Live config reload, including a bad value.
writeFileSync(join(data, 'config.toml'), 'font_size = 18\nopacity = "x"\n');
await page.locator('#toast:visible').waitFor({ timeout: 4000 });
assert.match(await page.locator('#toast').textContent(), /opacity/);
await page.waitForTimeout(300);
await shot('reload.png');

// Settings screen: changes apply at once and are written to the file, comments intact.
await page.keyboard.press('Escape');
await page.keyboard.press('Control+,');
await page.locator('.settings').waitFor();
await page.locator('#set-theme_name').selectOption('Catppuccin Latte');
await page.locator('[aria-label="Opacity"]').fill('0.5');
await page.locator('#set-cursor_style').selectOption('block');
await page.waitForTimeout(600);
await shot('settings.png');
assert.equal(await page.locator('#stage').evaluate(e => getComputedStyle(e).opacity), '0', 'terminals are hidden behind settings');
await page.getByRole('button', { name: 'Behavior' }).click();
await page.locator('#set-copy_on_select').check();
await shot('behavior.png');
await page.getByRole('button', { name: 'Window', exact: true }).click();
await page.locator('#set-initial_cols').fill('100');
await page.locator('#set-initial_cols').press('Tab');
await page.waitForTimeout(600);
await shot('window.png');
const saved = await readFile(join(data, 'config.toml'), 'utf8');
for (const line of ['theme_name = "Catppuccin Latte"', 'opacity = 0.5', 'cursor_style = "block"', 'initial_cols = 100', 'copy_on_select = true', 'font_size = 18'])
  assert.ok(saved.includes(line), line);
assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--solid')), '#eff1f5');
await page.getByRole('button', { name: 'Done' }).click();
assert.equal(await page.locator('.settings').count(), 0);

assert.deepEqual(errors, []);
await app.close();
console.log('e2e passed');
