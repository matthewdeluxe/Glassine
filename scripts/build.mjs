import * as esbuild from 'esbuild';
import { execFileSync } from 'node:child_process';
import { cpSync, rmSync } from 'node:fs';
import { join } from 'node:path';
rmSync('dist', { recursive: true, force: true });
const common = { bundle: true, sourcemap: false, logLevel: 'warning' };
await esbuild.build({ ...common, entryPoints: ['src/main/main.ts', 'src/main/preload.ts'], outdir: 'dist', platform: 'node', format: 'cjs', external: ['electron', 'node-pty'] });
await esbuild.build({ ...common, entryPoints: ['src/renderer/renderer.ts'], outdir: 'dist', platform: 'browser', format: 'iife' });
// Pure modules, built separately so the unit tests can import them.
await esbuild.build({ ...common, entryPoints: ['src/renderer/layout.ts', 'src/main/config.ts', 'src/main/profiles.ts', 'src/main/shellint.ts'], outdir: 'dist/lib', platform: 'node', format: 'cjs' });
cpSync('src/renderer/index.html', 'dist/index.html');
cpSync('src/renderer/styles.css', 'dist/styles.css');
cpSync('node_modules/@xterm/xterm/css/xterm.css', 'dist/xterm.css');
cpSync('assets/fonts', 'dist/fonts', { recursive: true });
// The one native piece of our own, for both Mac architectures. Node-API, so it needs no rebuild for Electron.
if (process.platform === 'darwin') {
  execFileSync('clang', ['-bundle', '-undefined', 'dynamic_lookup', '-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=11.0', '-O2',
    '-I', join(process.execPath, '../../include/node'), 'native/blur.c', '-framework', 'ApplicationServices', '-o', 'dist/blur.node'], { stdio: 'inherit' });
}
