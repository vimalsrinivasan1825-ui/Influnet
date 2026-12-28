#!/usr/bin/env node
/**
 * Export the mobile app for the browser into apps/web/public/m, where the
 * website serves it to phone visitors (apps/mobile/web/README.md).
 *
 *   node scripts/build-web-app.mjs
 *
 * Takes the website's own public values, so the two always talk to the same
 * Supabase project. Run it before `next build`: the output is not committed.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'apps/web/public/m');

/** The environment first (the Docker build), then apps/web/.env.local (a laptop). */
const local = {};
const file = join(root, 'apps/web/.env.local');
if (existsSync(file)) {
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) local[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
  }
}
const value = (name) => process.env[name] || local[name] || '';

const env = {
  ...process.env,
  CI: '1',
  INFLUNET_WEB_APP: '1',
  // Only what is named here: apps/mobile/.env.local may point somewhere else.
  EXPO_NO_DOTENV: '1',
  EXPO_NO_TELEMETRY: '1',
  EXPO_PUBLIC_SUPABASE_URL: value('NEXT_PUBLIC_SUPABASE_URL'),
  EXPO_PUBLIC_SUPABASE_ANON_KEY: value('NEXT_PUBLIC_SUPABASE_ANON_KEY'),
  EXPO_PUBLIC_STREAM_API_KEY: value('NEXT_PUBLIC_STREAM_API_KEY'),
};
for (const name of ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY']) {
  if (!env[name]) {
    console.error(`${name.replace('EXPO', 'NEXT')} is not set.`);
    process.exit(1);
  }
}

rmSync(out, { recursive: true, force: true });
// --clear: Metro keeps EXPO_PUBLIC_* values in its cache, and a stale chat key
// looks like "No connection" in every conversation.
const run = spawnSync('npx', ['expo', 'export', '--platform', 'web', '--clear', '--output-dir', out], {
  cwd: join(root, 'apps/mobile'),
  env,
  stdio: 'inherit',
});
if (run.status !== 0 || !existsSync(join(out, 'index.html'))) {
  console.error('The web app did not build.');
  process.exit(run.status || 1);
}
