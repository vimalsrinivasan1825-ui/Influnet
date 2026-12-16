#!/usr/bin/env node
/**
 * Revoke a TCC API key. It stops working on the next request.
 *
 *   node --env-file=apps/web/.env.local scripts/tcc-revoke-key.mjs --prefix influnet_live_1a2b3c4d
 *   node --env-file=apps/web/.env.local scripts/tcc-revoke-key.mjs --list
 */

import { createClient } from '@supabase/supabase-js';

const args = process.argv.slice(2);
const prefix = args.includes('--prefix') ? args[args.indexOf('--prefix') + 1] : null;
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceKey) {
  console.error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (use --env-file).');
  process.exit(2);
}
const db = createClient(url, serviceKey, { auth: { persistSession: false } });

if (args.includes('--list')) {
  const { data, error } = await db
    .from('api_keys')
    .select('name, key_prefix, created_at, last_used_at, revoked_at')
    .order('created_at');
  if (error) {
    console.error(error.message);
    process.exit(1);
  }
  console.table(data);
  process.exit(0);
}

// A short or missing prefix would revoke every key at once.
if (!prefix || !/^influnet_live_[0-9a-f]{8}$/.test(prefix)) {
  console.error('Usage: tcc-revoke-key.mjs --prefix influnet_live_<8 characters>  |  --list');
  process.exit(2);
}

const { data, error } = await db
  .from('api_keys')
  .update({ revoked_at: new Date().toISOString() })
  .eq('key_prefix', prefix)
  .is('revoked_at', null)
  .select('name, key_prefix');
if (error) {
  console.error(error.message);
  process.exit(1);
}
if (!data.length) {
  console.error('No active key has that prefix.');
  process.exit(1);
}
console.log(`Revoked: ${data.map((k) => `${k.name} (${k.key_prefix})`).join(', ')}`);
