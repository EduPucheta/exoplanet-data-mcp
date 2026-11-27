import { BigQuery } from "@google-cloud/bigquery";

let client: BigQuery | undefined;

export function projectId(): string {
  const id = process.env.GCP_PROJECT_ID;
  if (!id) throw new Error("GCP_PROJECT_ID is not set");
  return id;
}

export function location(): string {
  return process.env.BQ_LOCATION ?? "US";
}

/**
 * BigQuery client authenticated as the read-only mcp-reader service account.
 *
 * On Vercel the key JSON lives in the GCP_SA_KEY environment variable. Locally you can
 * leave GCP_SA_KEY unset and point GOOGLE_APPLICATION_CREDENTIALS at the key file instead.
 */
export function bigquery(): BigQuery {
  if (client) return client;
  const key = process.env.GCP_SA_KEY;
  client = new BigQuery({
    projectId: projectId(),
    location: location(),
    ...(key ? { credentials: JSON.parse(key) } : {}),
  });
  return client;
}

/**
 * The client returns DATE, TIMESTAMP and NUMERIC values as wrapper objects like
 * { value: "2024-01-01" }. Unwrap them so tool output is plain JSON.
 */
export function toPlainJson(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, v) => {
      if (v && typeof v === "object" && !Array.isArray(v)) {
        const keys = Object.keys(v);
        if (keys.length === 1 && keys[0] === "value") return (v as { value: unknown }).value;
      }
      return typeof v === "bigint" ? v.toString() : v;
    }),
  );
}
