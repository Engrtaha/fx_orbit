// ── npm run whisper:setup: local dictation on this machine ──────────────────
// Installs the speech library, which is not a dependency (its runtimes are
// ~460 MB, so only a machine that wants dictation carries it), downloads the
// Whisper model (~80 MB, into ~/.cache/fxorbit/models) and transcribes a
// second of silence to prove it loads. npm ci, a fresh clone or an npm install
// run by npm run dev (after a pull that added a package) removes the library:
// run this again then.
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PKG = '@huggingface/transformers';

console.log(`Installing ${PKG} (not saved to package.json)…`);
// Windows runs npm through a shell (npm.cmd); one string avoids Node's DEP0190 warning.
const r = process.platform === 'win32'
  ? spawnSync(`npm i --no-save ${PKG}`, { cwd: root, stdio: 'inherit', shell: true })
  : spawnSync('npm', ['i', '--no-save', PKG], { cwd: root, stdio: 'inherit' });
if (r.status !== 0) {
  console.error(`npm i --no-save ${PKG} failed; nothing else was changed.`);
  process.exit(1);
}

process.env.FXORBIT_WHISPER = '1';
const { whisperStatus, transcribe, SAMPLE_RATE } = await import('../server/transcribe.js');
console.log(`Loading ${whisperStatus().model} (the first run downloads ~80 MB)…`);
for (let waited = 0; !whisperStatus().ready; waited += 2) {
  const { error } = whisperStatus();
  if (error) { console.error(`The model did not load: ${error}`); process.exit(1); }
  if (waited >= 600) { console.error('The model did not load within 10 minutes (slow or no connection?). Run this again.'); process.exit(1); }
  await new Promise((res) => { setTimeout(res, 2000); });
}
const out = await transcribe(Buffer.alloc(SAMPLE_RATE * 4)); // one second of silence
if (out.error) { console.error(`The model loaded but did not transcribe: ${out.error}`); process.exit(1); }
console.log('Local dictation is ready. Start the app with it on:');
console.log(process.platform === 'win32' ? "  $env:FXORBIT_WHISPER='1'; npm run dev   (PowerShell)" : '  FXORBIT_WHISPER=1 npm run dev');
