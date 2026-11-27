// Guardrails for everything the MCP server sends to BigQuery.

/** The only dataset the server will read. */
export const MARTS_DATASET = "marts";

/**
 * Per-query cost cap. BigQuery fails a query that would bill more than this instead of
 * running it. All marts together are well under this size, so legitimate queries fit.
 */
export const MAX_BYTES_BILLED = 100 * 1024 * 1024; // 100 MiB

export const DEFAULT_ROW_LIMIT = 100;
export const MAX_ROW_LIMIT = 1000;

export const QUERY_TIMEOUT_MS = 30_000;
