#!/usr/bin/env node
// Registers the database merge driver in this clone's .git/config (git keeps
// merge drivers out of the repository, so each clone needs this once). Runs on
// `npm install`; does nothing outside a git checkout.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

if (existsSync('.git')) {
  try {
    execFileSync('git', ['config', 'merge.fxorbit-db.name', 'FxOrbit SQLite archive merge']);
    execFileSync('git', ['config', 'merge.fxorbit-db.driver', 'node scripts/merge-db.mjs %O %A %B']);
    console.log('[setup-git] data/fxorbit.db merges automatically (merge.fxorbit-db)');
  } catch (err) {
    console.warn(`[setup-git] skipped: ${err.message}`);
  }
}
