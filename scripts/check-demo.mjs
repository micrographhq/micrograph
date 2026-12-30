import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

// Only the demo's own modules. Astro bundles live in generated subdirectories.
for (const entry of readdirSync('worker/public', { withFileTypes: true })) {
  if (entry.isFile() && /\.m?js$/.test(entry.name)) {
    execFileSync(process.execPath, ['--check', 'worker/public/' + entry.name], { stdio: 'inherit' });
  }
}
