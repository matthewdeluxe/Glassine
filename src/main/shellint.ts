import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Profile } from '../shared';

// zsh is started with ZDOTDIR pointing at this file. It puts ZDOTDIR back, so that every other startup
// file is read from its usual place, then adds prompt marks and the working directory to each prompt.
export const ZSH_INTEGRATION = `if [[ -n "\${GLASSINE_ZDOTDIR+x}" ]]; then
  export ZDOTDIR="$GLASSINE_ZDOTDIR"; unset GLASSINE_ZDOTDIR
else
  unset ZDOTDIR
fi
[[ -f "\${ZDOTDIR:-$HOME}/.zshenv" ]] && source "\${ZDOTDIR:-$HOME}/.zshenv"
if [[ -o interactive ]]; then
  _glassine_precmd() {
    local code=$? c dir= i
    # Percent-encode byte by byte: the reader parses this as a URL.
    emulate -L zsh; setopt no_multibyte
    for (( i = 1; i <= \${#PWD}; i++ )); do
      c=$PWD[i]
      [[ $c == [A-Za-z0-9/._~-] ]] || printf -v c '%%%02X' $(( #c ))
      dir+=$c
    done
    printf '\\e]133;D;%d\\a\\e]133;A\\a\\e]7;file://%s\\a' $code "$dir"
  }
  precmd_functions+=(_glassine_precmd)
fi
`;

export function writeZshIntegration(dataDir: string): string {
  const dir = join(dataDir, 'zsh');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, '.zshenv'), ZSH_INTEGRATION);
  return dir;
}

// Passed inline with -Command so no execution policy change is needed. It runs after the user's own
// profile and wraps whatever prompt is already there (oh-my-posh, starship). Single quotes only.
export const PWSH_INTEGRATION = [
  "$global:__tPrompt = $function:prompt",
  "function global:prompt { $ok = $?; $code = $global:LASTEXITCODE; $e = [string][char]27; $b = [string][char]7",
  "$status = if ($ok) { 0 } elseif ($code) { $code } else { 1 }",
  "$loc = $executionContext.SessionState.Path.CurrentLocation",
  "$pre = $e + ']133;D;' + $status + $b + $e + ']133;A' + $b",
  "if ($loc.Provider.Name -eq 'FileSystem') { $pre += $e + ']9;9;' + $loc.ProviderPath + $b }",
  "$global:LASTEXITCODE = $code",
  "if (-not $ok) { Write-Error 'status' -ErrorAction Ignore }",
  "$out = & $global:__tPrompt",
  "$pre + ($out -join [string][char]10) + $e + ']133;B' + $b }",
].join('; ');

export function integrate(p: Profile, env: Record<string, string>, enabled: boolean, zshDir?: string): string[] {
  if (!enabled) return p.args;
  if (p.kind === 'pwsh') return [...p.args, '-NoExit', '-Command', PWSH_INTEGRATION];
  if (p.kind === 'posix' && zshDir && basename(p.command) === 'zsh') {
    if (env.ZDOTDIR !== undefined) env.GLASSINE_ZDOTDIR = env.ZDOTDIR;
    env.ZDOTDIR = zshDir;
  }
  if (p.kind === 'cmd') {
    const key = Object.keys(env).find(k => k.toUpperCase() === 'PROMPT') ?? 'PROMPT';
    env[key] = '$E]133;A$E\\$E]9;9;$P$E\\' + (env[key] ?? '$P$G');
  }
  return p.args;
}
