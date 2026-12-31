import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import type { Config, Profile } from '../shared';

const COLORS = { pwsh: '#61afef', winps: '#4b7bd6', cmd: '#9aa0a6', wsl: '#e5944c', git: '#98c379', ssh: '#c678dd', posix: '#98c379', custom: '#56b6c2' };

export function sshHosts(text: string): string[] {
  const hosts: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*Host(?:\s+|\s*=\s*)(.+?)\s*$/i.exec(line);
    // A leading "-" would be read by ssh as an option.
    if (m) for (const h of m[1].split(/\s+/)) if (/^[\w.@][\w.@:-]*$/.test(h) && !hosts.includes(h)) hosts.push(h);
  }
  return hosts;
}

/** `wsl -l -q` writes UTF-16LE. */
export function wslDistros(out: Buffer): string[] {
  return out.toString('utf16le').replace(/\uFEFF|\0/g, '').split(/\r?\n/).map(s => s.trim())
    .filter(s => s && !s.startsWith('-') && !s.startsWith('docker-desktop'));
}

// wsl.exe can take seconds to answer and the call blocks the app, so ask once per run.
let distros: string[] | undefined;
function listDistros(wsl: string): string[] {
  if (!distros) {
    try { distros = wslDistros(execFileSync(wsl, ['-l', '-q'], { timeout: 3000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })); }
    catch { distros = []; /* WSL not installed or not responding */ }
  }
  return distros;
}

export function detectProfiles(platform: string, env: NodeJS.ProcessEnv, home: string, config: Config): Profile[] {
  const list: Profile[] = [];
  const add = (name: string, command: string, args: string[], kind: Profile['kind'], color: string) =>
    list.push({ id: name, name, command, args, kind, color });
  if (platform === 'win32') {
    const root = env.SystemRoot ?? 'C:\\Windows';
    const pwsh = [...(env.Path ?? env.PATH ?? '').split(';').filter(Boolean), join(env.ProgramFiles ?? 'C:\\Program Files', 'PowerShell', '7')]
      .map(d => join(d, 'pwsh.exe')).find(p => existsSync(p));
    if (pwsh) add('PowerShell', pwsh, ['-NoLogo'], 'pwsh', COLORS.pwsh);
    add('Windows PowerShell', join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoLogo'], 'pwsh', COLORS.winps);
    add('Command Prompt', env.ComSpec ?? join(root, 'System32', 'cmd.exe'), [], 'cmd', COLORS.cmd);
    const wsl = join(root, 'System32', 'wsl.exe');
    if (existsSync(wsl)) {
      for (const d of listDistros(wsl)) add(`WSL: ${d}`, wsl, ['-d', d], 'wsl', COLORS.wsl);
    }
    const gitBash = join(env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe');
    if (existsSync(gitBash)) add('Git Bash', gitBash, ['--login', '-i'], 'posix', COLORS.git);
  } else {
    const sh = env.SHELL ?? '/bin/sh';
    add(sh.split('/').pop()!, sh, platform === 'darwin' ? ['-l'] : [], 'posix', COLORS.posix);
  }
  if (config.ssh_hosts) {
    const file = join(home, '.ssh', 'config');
    if (existsSync(file)) {
      const ssh = platform === 'win32' ? join(env.SystemRoot ?? 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe') : 'ssh';
      for (const h of sshHosts(readFileSync(file, 'utf8'))) add(`SSH: ${h}`, ssh, [h], 'ssh', COLORS.ssh);
    }
  }
  for (const p of config.profiles) {
    if (typeof p?.name !== 'string' || typeof p.command !== 'string') continue;
    const at = list.findIndex(x => x.name === p.name);
    const made: Profile = { id: p.name, name: p.name, command: p.command, args: Array.isArray(p.args) ? p.args.map(String) : [],
      color: typeof p.color === 'string' ? p.color : COLORS.custom, kind: 'custom', cwd: typeof p.cwd === 'string' ? p.cwd : undefined };
    if (at >= 0) list[at] = made; else list.push(made);
  }
  return list;
}
