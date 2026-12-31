// Captures the README pictures from the packaged Windows app. The pictures go to the log as base64,
// between BEGIN and END markers. Run by CI when the commit message contains [screenshots].
import { _electron } from 'playwright';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const data = mkdtempSync(join(tmpdir(), 'glassine-shots-'));
writeFileSync(join(data, 'config.toml'), 'opacity = 1.0\nblur = "none"\nssh_hosts = false\n');
const demo = 'C:\\demo';
// The runner's account name means nothing to a reader.
writeFileSync(join(data, 'starship.toml'), '[username]\ndisabled = true\n');
for (const d of ['docs', 'scripts', 'src']) mkdirSync(join(demo, d), { recursive: true });
for (const f of ['README.md', 'deploy.ps1', 'config.toml']) writeFileSync(join(demo, f), 'demo\n');
const app = await _electron.launch({ executablePath: resolve('release/win-unpacked/Glassine.exe'), colorScheme: 'dark', env: { ...process.env, STARSHIP_CONFIG: join(data, 'starship.toml'), TERM_USER_DATA: data, TERM_NO_CONFIRM: '1' } });
const page = await app.firstWindow();
const wait = ms => page.waitForTimeout(ms);
const type = async (text, ms = 2500) => { await page.keyboard.type(`${text}\n`); await wait(ms); };
async function shot(name) {
  // CI runners are elevated; the README shows a normal window.
  await page.evaluate(() => { document.body.classList.remove('admin'); document.querySelector('#title').textContent = 'Glassine'; });
  const png = (await page.screenshot()).toString('base64');
  console.log(`BEGIN ${name}\n${png.match(/.{1,200}/g).join('\n')}\nEND ${name}`);
}
await page.locator('.pane').first().waitFor();
await wait(9000);
await type(`cd ${demo}; Clear-Host`);
await type('Get-ChildItem -Name', 4000);
await page.keyboard.press('Control+Shift+D');
await wait(7000);
await type('$PSVersionTable | Format-Table PSVersion, PSEdition, OS', 4000);
await page.keyboard.press('Control+Shift+E');
await wait(3000);
await page.keyboard.press('Control+Shift+P');
await type('split with: command prompt', 500);
await wait(3000);
await type(`cd /d ${demo} & cls & ver`);
await shot('terminal');
await page.keyboard.press('Control+Shift+P');
await wait(800);
await shot('palette');
await page.keyboard.press('Escape');
await page.keyboard.press('Control+,');
await wait(1500);
await shot('settings');
await app.close();
