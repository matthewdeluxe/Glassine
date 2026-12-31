import type { Profile } from '../shared';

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

export function integrate(p: Profile, env: Record<string, string>, enabled: boolean): string[] {
  if (!enabled) return p.args;
  if (p.kind === 'pwsh') return [...p.args, '-NoExit', '-Command', PWSH_INTEGRATION];
  if (p.kind === 'cmd') {
    const key = Object.keys(env).find(k => k.toUpperCase() === 'PROMPT') ?? 'PROMPT';
    env[key] = '$E]133;A$E\\$E]9;9;$P$E\\' + (env[key] ?? '$P$G');
  }
  return p.args;
}
