import type { SupabaseClient } from '@supabase/supabase-js';

export interface Customer {
  id: string;
  name: string | null;
  role: string;
}

/** The one customer account with this email (any case), or why there is not one. */
export async function customerByEmail(
  supabase: SupabaseClient,
  email: string,
): Promise<{ customer: Customer } | { problem: string; status: 404 | 409 | 500 }> {
  // `_` and `%` are legal in an address and are wildcards to ILIKE.
  const exact = email.trim().replace(/[\\%_]/g, '\\$&');
  const { data, error } = await supabase
    .from('profiles').select('id, name, role').ilike('email', exact).neq('role', 'admin').limit(2);
  if (error) return { problem: 'Could not look up that account', status: 500 };
  if (!data?.length) return { problem: 'No account with that email', status: 404 };
  if (data.length > 1) return { problem: 'More than one account has that email', status: 409 };
  return { customer: data[0] as Customer };
}
