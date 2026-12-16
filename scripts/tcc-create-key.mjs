#!/usr/bin/env node
/**
 * Create a TCC API key. The full key is printed ONCE; only its SHA-256 hash is
 * stored, so a lost key is revoked and replaced, never recovered.
 *
 *   node --env-file=apps/web/.env.local scripts/tcc-create-key.mjs --name "TCC dev"
 *
 * The env file decides which database gets the key.
 */

import { createHash, randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const args = process.argv.slice(2);
const name = args[args.indexOf('--name') + 1];
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!args.includes('--name') || !name || name.startsWith('--')) {
  console.error('Usage: tcc-create-key.mjs --name "TCC production"');
  process.exit(2);
}
if (!url || !serviceKey) {
  console.error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (use --env-file).');
  process.exit(2);
}

const key = `influnet_live_${randomBytes(32).toString('hex')}`;
const prefix = key.slice(0, 'influnet_live_'.length + 8);

const db = createClient(url, serviceKey, { auth: { persistSession: false } });
const { error } = await db.from('api_keys').insert({
  name,
  key_prefix: prefix,
  key_hash: createHash('sha256').update(key).digest('hex'),
  scopes: ['tcc:read'],
});
if (error) {
  console.error(`Could not create the key: ${error.message}`);
  process.exit(1);
}

console.error(`Database: ${new URL(url).host}`);
console.error(`Name:     ${name}`);
console.error(`Prefix:   ${prefix}  (use this to revoke)`);
console.error('Key (shown once, store it in a password manager):');
console.log(key);
