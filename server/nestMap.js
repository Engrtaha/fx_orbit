// Home.md for Obsidian: every document of the Context Nest vault under its title, grouped by folder.
// The vault's own links are contextnest:// addresses, which Obsidian cannot follow, and many files are
// named by id (td-my0etqt2), so without this page the vault is a list of codes with no way between them.
//   ctx list --json | node server/nestMap.js <vault folder>
import fs from 'node:fs';
import path from 'node:path';

const ORDER = ['skills', 'research', 'team', 'plans', 'decisions', 'sessions'];
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const tag = (t) => `#${String(t).replace(/^#/, '')}`;

// docs: [{ id: 'nodes/research/2026-12-26-x', title, tags }] as `ctx list --json` gives them.
export function nestMap(docs) {
  const groups = new Map();
  for (const d of docs) {
    const [, folder = 'other', ...rest] = d.id.split('/');
    if (!rest.length || rest.at(-1) === 'INDEX') continue;
    const day = rest.length > 1 ? rest[0] : '';
    const g = groups.get(folder) ?? groups.set(folder, new Map()).get(folder);
    (g.get(day) ?? g.set(day, []).get(day)).push(d);
  }
  const out = ['# FX Orbit vault', '', 'Every document by title. Written by FX Orbit (`server/nestMap.js`) each time the team records a decision.',
    'Read here; change a document with `ctx update`, not in Obsidian: each one carries a version and a checksum.', ''];
  const folders = [...groups.keys()].sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b));
  for (const folder of folders) {
    const days = groups.get(folder); const count = [...days.values()].reduce((n, v) => n + v.length, 0);
    out.push(`## ${cap(folder)} (${count})`, '');
    for (const day of [...days.keys()].sort().reverse()) {
      if (day) out.push(`### ${day}`, '');
      const dated = /^\d/.test(days.get(day)[0].id.split('/').at(-1)) || day; // dated notes newest first, the rest by name
      const list = days.get(day).sort((a, b) => (dated ? b.id.localeCompare(a.id) : a.title.localeCompare(b.title)));
      for (const d of list) out.push(`- [[${d.id}|${String(d.title).replace(/[[\]|]/g, ' ')}]] ${(d.tags ?? []).map(tag).join(' ')}`.trimEnd());
      out.push('');
    }
  }
  return out.join('\n');
}

export const writeNestMap = (vault, docs) => fs.writeFileSync(path.join(vault, 'Home.md'), nestMap(docs));

if (process.argv[1]?.endsWith('nestMap.js')) {
  let s = ''; process.stdin.setEncoding('utf8').on('data', (d) => { s += d; }).on('end', () => {
    const docs = JSON.parse(s.slice(s.indexOf('['))); writeNestMap(process.argv[2], docs); console.log(`Home.md: ${docs.length} documents`);
  });
}
