import { serviceRoleClient } from "@/lib/supabase/service";
import { logger } from "@/lib/logger";
import { flag } from "@/lib/feature-flags";

/**
 * Test accounts (migration 212).
 *
 * The team flags accounts it tests with from the admin console. A real user
 * must never see one; test accounts see each other so whole deals can still be
 * run end to end. The database enforces the parts it can (campaign lists, and
 * no request / application / conversation across the line). These helpers
 * cover the reads that go through SECURITY DEFINER RPCs or the service role,
 * where RLS cannot.
 *
 * `profiles.is_test_user` is not in `authenticated`'s column grants, so it is
 * read here with the service role. Failure degrades to "nobody is a test
 * account" — the same as before the feature existed — and is logged.
 */

/** Which of `ids` are test accounts. */
export async function testAccountIds(
  ids: Iterable<string | null | undefined>,
): Promise<Set<string>> {
  const list = [
    ...new Set(
      [...ids].filter(
        (v): v is string => typeof v === "string" && v.length > 0,
      ),
    ),
  ];
  if (list.length === 0) return new Set();
  const out = new Set<string>();
  try {
    const admin = serviceRoleClient();
    if (!admin) return new Set();
    for (let i = 0; i < list.length; i += 200) {
      const { data, error } = await admin
        .from("profiles")
        .select("id")
        .in("id", list.slice(i, i + 200))
        .eq("is_test_user", true);
      if (error) {
        logger.warn("test-accounts: lookup failed, treating all as real", {
          error: error.message,
        });
        return new Set();
      }
      for (const r of data ?? []) out.add((r as { id: string }).id);
    }
  } catch (err) {
    // Never let this break a page or a counter.
    logger.warn("test-accounts: lookup threw, treating all as real", {
      error: String(err),
    });
    return new Set();
  }
  return out;
}

export async function isTestAccount(
  id: string | null | undefined,
): Promise<boolean> {
  if (!id) return false;
  return (await testAccountIds([id])).has(id);
}

/**
 * The ids in `ids` the viewer may NOT see. Empty when the viewer is a test
 * account (they see everyone). `viewerId` null means an anonymous visitor,
 * who counts as real.
 */
export async function hiddenFromViewer(
  viewerId: string | null | undefined,
  ids: Iterable<string | null | undefined>,
): Promise<Set<string>> {
  if (flag("test_accounts_mixed")) return new Set();
  const all = [...ids, viewerId];
  const tests = await testAccountIds(all);
  if (viewerId && tests.has(viewerId)) return new Set();
  return tests;
}

/** Whether two people already have a conversation. Unreadable counts as no. */
export async function shareAChat(
  supabase: any,
  a: string,
  b: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("conversations")
    .select(
      "id, a:conversation_participants!inner(user_id), b:conversation_participants!inner(user_id)",
    )
    .eq("a.user_id", a)
    .eq("b.user_id", b)
    .limit(1);
  return !error && (data?.length ?? 0) > 0;
}

/** True when exactly one of the two is a test account. */
export async function crossesTestBoundary(
  a: string,
  b: string,
): Promise<boolean> {
  if (flag("test_accounts_mixed")) return false;
  const tests = await testAccountIds([a, b]);
  return tests.has(a) !== tests.has(b);
}

export const TEST_BOUNDARY_MESSAGE =
  "This account is not available. Test accounts can only connect with other test accounts.";
