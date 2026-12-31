/**
 * Checks a query before it reaches mcp_query() (migration 265).
 *
 * The database is the real wall: that function runs as a role that can read only
 * the listed columns, inside a read-only transaction. This closes what a role
 * cannot: calling a function that answers with somebody's private details. So
 * functions are an allow-list, and the few ways to hide a name are refused.
 */
const WORDS = `
  select from where and or not in exists any all some as on using join lateral union intersect except by
  having case when then else distinct over filter group within values materialized partition limit offset is between like ilike with
  numeric decimal varchar char interval timestamp
  count sum avg min max stddev variance percentile_cont percentile_disc mode corr bool_and bool_or
  array_agg string_agg json_agg jsonb_agg json_build_object jsonb_build_object jsonb_object_agg
  row_number rank dense_rank lag lead first_value last_value ntile
  coalesce nullif greatest least abs ceil ceiling floor round trunc power sqrt ln log mod sign width_bucket
  date date_trunc date_part extract age now to_char to_date to_timestamp make_date make_interval generate_series justify_days
  lower upper length char_length trim ltrim rtrim btrim left right substring substr position strpos split_part replace
  regexp_replace regexp_match starts_with concat concat_ws initcap
  array_length cardinality unnest array_position array_to_string string_to_array
  jsonb_array_length jsonb_array_elements jsonb_array_elements_text jsonb_object_keys jsonb_each jsonb_each_text jsonb_typeof
`;
const ALLOWED = new Set(WORDS.trim().split(/\s+/));

/** The query with every string emptied, or why it was refused. */
function withoutStrings(sql: string): { text: string } | { problem: string } {
  let text = '';
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i]!;
    if (c === "'") {
      // E'…', U&'…', B'…' read their contents differently.
      if (/[\w&]/.test(sql[i - 1] ?? ' ')) return { problem: 'Use plain quotes for text, without a letter in front.' };
      for (i++; ; i++) {
        if (i >= sql.length) return { problem: 'A quote is not closed.' };
        if (sql[i] !== "'") continue;
        if (sql[i + 1] !== "'") break;
        i++;
      }
      text += "''";
    } else {
      text += c;
    }
  }
  return { text };
}

/** Why this query may not run, or null when it may. */
export function sqlProblem(sql: string): string | null {
  if (sql.length > 6000) return 'That query is too long.';
  const stripped = withoutStrings(sql);
  if ('problem' in stripped) return stripped.problem;
  const text = stripped.text.toLowerCase();

  if (/[^\t\n\r\x20-\x7e]/.test(text)) return 'Use plain English letters outside quotes.';
  if (/[;"$\\`]|--|\/\*/.test(text)) return 'One query only, without comments, semicolons or double quotes.';
  if (!/^\s*(select|with)\b/.test(text)) return 'Only SELECT queries are allowed.';
  const word = text.match(/\b(pg_\w+|information_schema|into|insert|update|delete|merge|current_setting|set_config)\b/)?.[1];
  if (word) return `"${word}" is not allowed here.`;
  for (const m of text.matchAll(/([a-z_][a-z0-9_]*)\s*\(/g)) {
    if (!ALLOWED.has(m[1]!)) return `The function "${m[1]}" is not on the allowed list.`;
  }
  return null;
}
