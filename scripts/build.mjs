import * as esbuild from 'esbuild';
import { cpSync, rmSync } from 'node:fs';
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
