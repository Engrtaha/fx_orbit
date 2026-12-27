// Copies TradingAgents' compute code (Apache-2.0) into src/vendor/tradingagents, types removed and
// nothing else changed, so FX Orbit's risk figures are the original's own arithmetic.
//   node scripts/vendor-tradingagents.mjs <path to a checkout of TauricResearch/TradingAgents>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { stripTypeScriptTypes } from 'node:module';

const from = process.argv[2];
if (!from || !fs.existsSync(path.join(from, 'src/compute/risk.ts'))) throw new Error('give the path of a TradingAgents checkout');
const out = path.resolve('src/vendor/tradingagents');
const FILES = ['compute/series.ts', 'compute/risk.ts', 'compute/correlation.ts', 'compute/portfolio.ts', 'compute/optimize.ts', 'compute/indicators.ts', 'contracts/limits.ts'];
const commit = execFileSync('git', ['-C', from, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
for (const f of FILES) {
  const to = path.join(out, f.replace(/\.ts$/, '.js'));
  fs.mkdirSync(path.dirname(to), { recursive: true });
  const src = fs.readFileSync(path.join(from, 'src', f), 'utf8');
  fs.writeFileSync(to, `// Vendored from TauricResearch/TradingAgents@${commit.slice(0, 12)} src/${f}: types removed, otherwise unchanged.\n${stripTypeScriptTypes(src, { mode: 'transform' })}`);
}
fs.copyFileSync(path.join(from, 'LICENSE'), path.join(out, 'LICENSE'));
fs.writeFileSync(path.join(out, 'README.md'), `# Vendored: TradingAgents compute\n\nSource: https://github.com/TauricResearch/TradingAgents at commit \`${commit}\` (Apache-2.0, see LICENSE).\nFiles: ${FILES.map((f) => `\`src/${f}\``).join(', ')}.\nChange made: TypeScript types removed by Node's \`stripTypeScriptTypes\`; one header line added to each file. Nothing else.\nRebuild: \`node scripts/vendor-tradingagents.mjs <checkout>\`. Do not edit these files by hand.\n`);
console.log('vendored', FILES.length, 'files at', commit.slice(0, 12));
