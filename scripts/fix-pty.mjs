// node-pty ships its macOS spawn-helper without the executable bit, and every shell then fails to start.
import { chmodSync, existsSync } from 'node:fs';
for (const arch of ['arm64', 'x64']) {
  const helper = `node_modules/node-pty/prebuilds/darwin-${arch}/spawn-helper`;
  if (existsSync(helper)) chmodSync(helper, 0o755);
}
