// First line of defense for run_query: a fast static check that gives clear error messages.
//
// It is NOT the security boundary on its own. Text checks on SQL can always be fooled by
// some clever syntax, so run_query also:
//   1. dry-runs the query and checks what BigQuery itself says: the statement type must be
//      SELECT and every referenced table must be in the marts dataset (lib/query.ts);
//   2. runs as mcp-reader, a service account that can only read marts (IAM);
//   3. sets maximumBytesBilled, so even an allowed query can't run up a bill.

const FORBIDDEN_KEYWORDS = [
  "insert", "update", "delete", "merge", "truncate",
  "create", "drop", "alter", "replace",
  "grant", "revoke",
  "call", "execute", "declare", "set", "begin", "commit", "rollback",
  "export", "load", "assert", "raise",
];

const FORBIDDEN_PATTERN = new RegExp(`\\b(${FORBIDDEN_KEYWORDS.join("|")})\\b`, "i");

export type GuardResult = { ok: true; sql: string } | { ok: false; reason: string };

/** Removes comments and string literals, keeping a space so tokens don't merge. */
export function stripCommentsAndStrings(sql: string): string {
  return sql.replace(
    /'''[\s\S]*?'''|"""[\s\S]*?"""|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|--[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\//g,
    " ",
  );
}

export function checkSelectOnly(sql: string): GuardResult {
  const query = sql.trim().replace(/;\s*$/, "");
  const code = stripCommentsAndStrings(query).trim();

  if (!code) return { ok: false, reason: "The query is empty." };
  if (code.includes(";")) return { ok: false, reason: "Only a single statement is allowed." };
  if (!/^(select|with)\b/i.test(code) && !/^\(\s*select\b/i.test(code)) {
    return { ok: false, reason: "Only SELECT queries are allowed (start with SELECT or WITH)." };
  }

  const forbidden = code.match(FORBIDDEN_PATTERN);
  if (forbidden) {
    return { ok: false, reason: `Keyword "${forbidden[1].toUpperCase()}" is not allowed. This server is read-only.` };
  }

  return { ok: true, sql: query };
}
