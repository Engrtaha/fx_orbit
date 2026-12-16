// Before `npm run dev`: a `git pull` that added a package leaves node_modules
// behind, and Vite then fails with "Failed to resolve import". If any package
// in package.json is missing, run `npm install` once, then carry on.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const missing = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
  .filter((name) => !existsSync(path.join(root, 'node_modules', name, 'package.json')));

if (missing.length) {
  console.log(`New packages since the last install (${missing.join(', ')}): running npm install…`);
  // Windows runs npm through a shell (npm.cmd); one string, no args array, avoids Node's DEP0190 warning.
  const r = process.platform === 'win32'
    ? spawnSync('npm install', { cwd: root, stdio: 'inherit', shell: true })
    : spawnSync('npm', ['install'], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error('npm install failed. Run it yourself, then npm run dev again.');
    process.exit(1);
  }
}
