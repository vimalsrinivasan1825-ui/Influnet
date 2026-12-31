#!/usr/bin/env node
/**
 * Provision a platform admin account.
 *
 * This is the ONLY supported way to create an admin. Do not create a normal
 * account and flip its role — migration 070 blocks that from any user session,
 * and doing it by hand in the SQL editor skips the audit-log entry.
 *
 * ── Two modes ────────────────────────────────────────────────────────────
 *   --invite    (default, recommended)
 *       Creates the account with NO password and prints a one-time invite link.
 *       The client clicks it and chooses their own password. The password never
 *       exists anywhere but in their head — not in this terminal, not in your
 *       shell history, not in a screenshot, not in a chat log.
 *       For a login that already exists, no link is made unless --invite is given.
 *
 *   --with-password
 *       Generates a 24-character random password locally and prints it ONCE.
 *       Only use this if the client cannot receive email. You must then deliver
 *       it out-of-band (a password manager share, not chat/email) and have them
 *       change it on first login.
 *
 *   --password <value>
 *       Sets an explicit password. For QA/staging accounts that a team shares
 *       and re-uses — it skips the invite round-trip and the emailed link, so a
 *       tester can sign in immediately on a fresh database.
 *
 *       NEVER use this against production. An explicit password lands in your
 *       shell history and in whatever channel you agreed it on, which is the
 *       exact exposure the other two modes exist to avoid.
 *
 * ── Usage ────────────────────────────────────────────────────────────────
 *   node --env-file=apps/web/.env.local scripts/create-admin.mjs \
 *     --email admin@influnet.com --name "Platform Admin" --confirm
 *
 *   node --env-file=apps/web/.env.local scripts/create-admin.mjs \
 *     --email admin@influnet.com --with-password --confirm
 *
 *   node --env-file=apps/web/.env.local scripts/create-admin.mjs --list
 *
 * ── Admin tier (migration 150/151) ────────────────────────────────────────
 *   --super (alias --developer)  grant Super Admin: every section, nothing hidden.
 *   --no-super                   explicitly revoke it (Business / Client Admin).
 *   neither                      keep the account's current tier; a new admin
 *                                starts as Business / Client Admin.
 *
 *   --owner                      make this super admin the console's one owner
 *                                (migrations 266, 272): the technical pages,
 *                                control room and Claude, and no other admin can
 *                                see this login. Use an address that belongs to
 *                                no customer account.
 *
 *   --forget-mac                 for a lost or replaced Mac: the owner's login opens on
 *                                no Mac until the owner registers one again, which
 *                                needs the password and the authenticator code. Changes
 *                                nothing else. Confirm the request is really theirs.
 *
 * ── Team (migration 176) ──────────────────────────────────────────────────
 *   A plain admin made here gets every non-developer section. Narrower admins
 *   and staff are created from the console (Team & roles), where a super admin
 *   picks their sections and hidden fields. Super admins are made ONLY here.
 *
 * Requires SUPABASE_SERVICE_ROLE_KEY and NEXT_PUBLIC_SUPABASE_URL in the env.
 * The service-role key is a full-database credential: run this from a trusted
 * machine, never from CI logs or a shared terminal.
 */

import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const val = (n) => {
  const i = args.indexOf(`--${n}`);
  return i !== -1 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : null;
};

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SITE = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

if (!URL_ || !KEY) {
  console.error('✗ NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.');
  console.error('  Try: node --env-file=apps/web/.env.local scripts/create-admin.mjs …');
  process.exit(1);
}
if (!KEY.startsWith('eyJ')) {
  console.error('✗ SUPABASE_SERVICE_ROLE_KEY does not look like a JWT.');
  console.error('  You may have used the `sbp_…` personal access token by mistake.');
  process.exit(1);
}

const sb = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });

// A 24-char alphabet-diverse password. ~142 bits from a CSPRNG — rejection
// sampling keeps the distribution uniform rather than modulo-biased.
function strongPassword(len = 24) {
  const abc = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%^&*-_=+';
  const max = 256 - (256 % abc.length);
  let out = '';
  while (out.length < len) {
    for (const b of randomBytes(len * 2)) {
      if (b >= max) continue;
      out += abc[b % abc.length];
      if (out.length === len) break;
    }
  }
  return out;
}

async function listAdmins() {
  const { data, error } = await sb
    .from('profiles')
    .select('id, email, name, created_at, is_super_admin')
    .eq('role', 'admin')
    .order('created_at');
  if (error) throw new Error(error.message);
  if (!data.length) return console.log('No admin accounts exist.');
  // Team tier (migration 176). Missing table = migration not applied yet.
  const { data: members } = await sb.from('admin_members').select('user_id, tier, disabled_at');
  const memberOf = new Map((members ?? []).map((m) => [m.user_id, m]));
  console.log(`\n${data.length} admin account(s):\n`);
  for (const a of data) {
    const m = memberOf.get(a.id);
    const tier = a.is_super_admin
      ? '[Developer / Super Admin]'
      : m?.tier === 'staff'
        ? `[Staff${m.disabled_at ? ', disabled' : ''}]`
        : `[Admin${m?.disabled_at ? ', disabled' : ''}]`;
    console.log(`  ${a.email.padEnd(34)} ${(a.name || '').padEnd(24)} ${tier.padEnd(26)} created ${a.created_at.slice(0, 10)}`);
    console.log(`  ${''.padEnd(34)} id: ${a.id}`);
  }
  console.log();
}

async function main() {
  if (flag('list')) return listAdmins();

  const email = (val('email') || '').trim().toLowerCase();
  const name = val('name') || 'Platform Admin';
  const explicitPassword = val('password');
  const withPassword = flag('with-password') || Boolean(explicitPassword);

  // Supabase rejects anything under 6 characters at the API boundary; failing
  // here names the problem instead of surfacing it as a generic auth error.
  if (explicitPassword && explicitPassword.length < 6) {
    console.error('✗ --password must be at least 6 characters.');
    process.exit(1);
  }

  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    console.error('✗ Pass a valid --email.');
    process.exit(1);
  }

  if (flag('forget-mac')) {
    const { data: owner, error } = await sb.rpc('console_owner_identity');
    if (error) throw new Error(error.message);
    const who = Array.isArray(owner) ? owner[0] : owner;
    if (who?.email?.toLowerCase() !== email) throw new Error(`${email} is not the console owner on ${new URL(URL_).hostname}.`);
    const { data: mac } = await sb.from('owner_devices').select('name, created_at').eq('user_id', who.id).maybeSingle();
    if (!mac) return console.log('No Mac is registered. Nothing to forget.');
    console.log(`Registered: ${mac.name}, since ${mac.created_at.slice(0, 10)} (${new URL(URL_).hostname})`);
    if (!flag('confirm')) return console.log('Re-run with --confirm to forget it.');
    const { error: gone } = await sb.from('owner_devices').delete().eq('user_id', who.id);
    if (gone) throw new Error(gone.message);
    await sb.from('admin_audit_log').insert({
      actor_id: null, actor_email: 'scripts/create-admin.mjs', action: 'developer_mac_forgotten', target_type: 'admin_session', metadata: {},
    });
    return console.log('Forgotten. Every sign-in it had opened is closed.');
  }

  if (!flag('confirm')) {
    console.log('\nAbout to provision a PLATFORM ADMIN — full access to every account and project.\n');
    console.log(`  email : ${email}`);
    console.log(`  name  : ${name}`);
    console.log(
      `  mode  : ${
        explicitPassword
          ? 'explicit password supplied (QA/staging only)'
          : withPassword
            ? 'generated password (printed once)'
            : 'invite link (client sets their own password)'
      }`,
    );
    console.log(`  target: ${URL_}\n`);
    console.log('Re-run with --confirm to proceed.\n');
    process.exit(0);
  }

  // Reuse the auth user if the email already exists, so re-running is safe.
  let userId = null;
  const { data: list } = await sb.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const existing = list?.users?.find((u) => u.email?.toLowerCase() === email);

  const password = explicitPassword ?? (withPassword ? strongPassword() : undefined);

  if (existing) {
    userId = existing.id;
    console.log(`• auth user already exists (${userId}) — reusing it.`);
    if (withPassword) {
      const { error } = await sb.auth.admin.updateUserById(userId, { password });
      if (error) throw new Error(`password reset failed: ${error.message}`);
      console.log('• password reset to a freshly generated one.');
    }
  } else {
    const { data, error } = await sb.auth.admin.createUser({
      email,
      email_confirm: true,
      ...(withPassword ? { password } : {}),
      user_metadata: { name, provisioned_as: 'admin' },
    });
    if (error) throw new Error(`could not create auth user: ${error.message}`);
    userId = data.user.id;
    console.log(`• auth user created (${userId}).`);
  }

  // null = keep the current tier. Re-running this for an existing super admin
  // without a flag must not quietly demote them.
  const isSuper = flag('no-super') ? false : flag('super') || flag('developer') ? true : null;

  // Promote through the guarded RPC so the audit trail is written.
  const { data: result, error: rpcErr } = await sb.rpc('provision_admin', {
    p_user_id: userId,
    p_email: email,
    p_name: name,
    p_is_super_admin: isSuper,
  });
  if (rpcErr) {
    throw new Error(
      `provision_admin failed: ${rpcErr.message}\n` +
        '  If this says the function does not exist, apply migration 070_admin_hardening.sql first.',
    );
  }
  console.log(`• profile promoted to admin (previous role: ${result?.previous_role ?? 'none'}, super_admin: ${result?.is_super_admin}).`);

  if (flag('owner')) {
    const { error } = await sb.rpc('set_console_owner', { p_user: userId });
    if (error) throw new Error(`could not set the owner: ${error.message}`);
    console.log('• this account is now the owner of the console.');
  }

  // Verify rather than trust the write.
  const { data: check } = await sb.from('profiles').select('role, is_super_admin').eq('id', userId).single();
  if (check?.role !== 'admin') throw new Error('verification failed — role is not admin after provisioning');
  console.log(`• verified: role is admin (is_super_admin: ${Boolean(check?.is_super_admin)}).`);

  console.log('\n─────────────────────────────────────────────────────────────');
  console.log('  ADMIN ACCOUNT READY');
  console.log('─────────────────────────────────────────────────────────────');
  console.log(`  Sign-in URL : ${SITE}/login`);
  console.log(`  Email       : ${email}`);
  console.log(`  User ID     : ${userId}`);

  if (explicitPassword) {
    console.log('  Password    : (the one you supplied)');
    console.log('\n  ⚠  QA/staging account. Do not reuse this password on production.');
  } else if (withPassword) {
    console.log(`  Password    : ${password}`);
    console.log('\n  ⚠  Shown once and never stored. Put it straight into a password');
    console.log('     manager. Do not paste it into chat, email, or a ticket.');
  } else if (existing && !flag('invite')) {
    console.log('  Password    : unchanged. Add --invite for a new set-password link.');
  } else {
    const { data: link, error: linkErr } = await sb.auth.admin.generateLink({
      type: 'recovery',
      email,
      options: { redirectTo: `${SITE}/reset-password` },
    });
    if (linkErr) {
      console.log(`\n  ⚠  Could not generate the invite link: ${linkErr.message}`);
      console.log(`     Have the client use "Forgot password" at ${SITE}/login instead.`);
    } else {
      console.log('\n  One-time set-password link (expires — send it promptly):');
      console.log(`  ${link.properties.action_link}`);
      console.log('\n  The client sets their own password. No password exists anywhere');
      console.log('  until they choose one.');
    }
  }

  console.log('\n  Next: enrol MFA at ' + SITE + '/dashboard/settings, then set');
  console.log('  ADMIN_REQUIRE_MFA=true to require it on every admin request.');
  console.log('─────────────────────────────────────────────────────────────\n');
}

main().catch((e) => {
  console.error(`\n✗ ${e.message}\n`);
  process.exit(1);
});
