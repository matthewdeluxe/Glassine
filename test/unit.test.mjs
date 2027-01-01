import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
const L = require('../dist/lib/renderer/layout.js');
const C = require('../dist/lib/main/config.js');
const P = require('../dist/lib/main/profiles.js');
const S = require('../dist/lib/main/shellint.js');

test('split, neighbor and remove', () => {
  let t = L.split({ pane: 1 }, 1, 'row', 2);
  t = L.split(t, 2, 'col', 3);
  assert.deepEqual(L.panes(t), [1, 2, 3]);
  assert.equal(L.neighbor(t, 1, 'right'), 2);
  assert.equal(L.neighbor(t, 2, 'down'), 3);
  assert.equal(L.neighbor(t, 3, 'left'), 1);
  assert.equal(L.neighbor(t, 1, 'left'), undefined);
  assert.deepEqual(L.panes(L.remove(t, 2)), [1, 3]);
  assert.equal(L.remove({ pane: 1 }, 1), null);
});

test('config merges over defaults and reports bad values', () => {
  const { config, error } = C.loadConfig('opacity = 5\nfont_size = "big"\n[keys]\nsplit_right = "ctrl+alt+d"\n', false);
  assert.equal(config.opacity, 1);
  assert.equal(config.font_size, 13);
  assert.equal(config.keys.split_right, 'ctrl+alt+d');
  assert.equal(config.keys.new_tab, 'ctrl+shift+t');
  assert.match(error, /font_size/);
  assert.match(C.loadConfig('= nope', false).error, /config\.toml/);
  assert.equal(C.loadConfig(C.TEMPLATE, false).error, undefined);
  const uncommented = C.TEMPLATE.split('\n').filter(l => /^# (\w+ =|\[|name|command|args|color)/.test(l)).map(l => l.slice(2)).join('\n');
  assert.equal(C.loadConfig(uncommented, false).error, undefined);
});

test('saving a setting keeps comments and stays above tables', () => {
  let t = C.setValue(C.TEMPLATE, 'opacity', 0.5);
  assert.match(t, /^opacity = 0\.5 +# 0\.3 to 1\.0$/m);
  t = C.setValue(t, 'opacity', 0.6);
  assert.equal(t.match(/^opacity/gm).length, 1);
  t = C.setValue('[keys]\r\nsplit_right = "ctrl+alt+d"\r\n', 'font_family', 'Cascadia "Mono"');
  assert.equal(C.loadConfig(t, false).config.font_family, 'Cascadia "Mono"');
  assert.equal(C.loadConfig(t, false).config.keys.split_right, 'ctrl+alt+d');
  assert.equal(C.loadConfig(C.setValue('', 'theme_name', 'Catppuccin Latte'), false).config.theme.background, '#eff1f5');
  assert.equal(C.loadConfig('theme_name = "Catppuccin Latte"\n[theme]\nbackground = "#000000"', false).config.theme.background, '#000000');
});

test('ssh config hosts skip wildcards and option-like names', () => {
  assert.deepEqual(P.sshHosts('Host a b\n  HostName x\nHost *\nhost=web-1\nHost -oProxyCommand=x !neg'), ['a', 'b', 'web-1']);
});

test('wsl output is UTF-16 and hides docker internals', () => {
  assert.deepEqual(P.wslDistros(Buffer.from('\uFEFFUbuntu\r\ndocker-desktop\r\nDebian\r\n', 'utf16le')), ['Ubuntu', 'Debian']);
});

test('custom profiles add to or replace detected ones', () => {
  const cfg = C.defaults(false);
  cfg.ssh_hosts = false;
  cfg.profiles = [{ name: 'bash', command: '/bin/bash', color: '#fff' }, { name: 'x', command: 'x' }, { name: 'broken' }];
  const list = P.detectProfiles('linux', { SHELL: '/bin/bash' }, '/nowhere', cfg);
  assert.deepEqual(list.map(p => p.name), ['bash', 'x']);
  assert.equal(list[0].color, '#fff');
});

test('zsh integration keeps the user ZDOTDIR and reports marks and directory', { skip: process.platform === 'win32' || spawnSync('zsh', ['-c', 'true']).status !== 0 }, () => {
  const data = mkdtempSync(join(tmpdir(), 'glassine-zsh-'));
  const home = join(data, 'home'), cwd = join(data, 'a b #1 100% é?\\x ');
  mkdirSync(home); mkdirSync(cwd);
  writeFileSync(join(home, '.zshrc'), 'echo rc-loaded\n');
  const env = { HOME: data, ZDOTDIR: home, PATH: process.env.PATH };
  S.integrate({ command: '/bin/zsh', args: ['-l'], kind: 'posix' }, env, true, S.writeZshIntegration(data));
  const out = spawnSync('zsh', ['-i', '-c', 'for f in $precmd_functions; do false; $f; done; echo "z=$ZDOTDIR"'], { cwd, env, encoding: 'utf8' }).stdout;
  assert.match(out, /rc-loaded/);
  assert.ok(out.includes(`z=${home}\n`), out);
  const url = /\x1b\]7;(file:[^\x07]*)\x07/.exec(out)[1];
  // The renderer decodes the URL this way.
  assert.equal(decodeURIComponent(new URL(url).pathname), realpathSync(cwd));
  assert.ok(out.includes('\x1b]133;D;1\x07\x1b]133;A\x07'), JSON.stringify(out));
});
