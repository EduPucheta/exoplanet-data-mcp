import { bigquery, location, projectId, toPlainJson } from "./bigquery";
import { MARTS_DATASET, MAX_BYTES_BILLED, QUERY_TIMEOUT_MS } from "./config";
import { checkSelectOnly } from "./sql-guard";

export class QueryRejectedError extends Error {}

type TableRef = { projectId: string; datasetId: string; tableId: string };

export type QueryResult = {
  rows: unknown[];
  row_count_returned: number;
  total_rows: number;
  truncated: boolean;
  bytes_billed: number;
};

/**
 * Runs a read-only SELECT against the marts dataset.
 *
 * Unqualified table names resolve to marts (defaultDataset), so "select * from fct_planets" works.
 */
export async function runReadOnlyQuery(sql: string, rowLimit: number): Promise<QueryResult> {
  const guard = checkSelectOnly(sql);
  if (!guard.ok) throw new QueryRejectedError(guard.reason);

  const bq = bigquery();
  const project = projectId();
  const baseOptions = {
    query: guard.sql,
    useLegacySql: false,
    location: location(),
    defaultDataset: { projectId: project, datasetId: MARTS_DATASET },
  };

  // Dry run: free, and BigQuery tells us exactly what the query is and what it would touch.
  const [dryRun] = await bq.createQueryJob({ ...baseOptions, dryRun: true });
  const stats = dryRun.metadata?.statistics?.query ?? {};

  if (stats.statementType !== "SELECT") {
    throw new QueryRejectedError(`Only SELECT statements are allowed (got ${stats.statementType ?? "unknown"}).`);
  }

  // Blocks other datasets, and also BigQuery public datasets, which mcp-reader could
  // otherwise query and bill to this project.
  const outside = ((stats.referencedTables ?? []) as TableRef[]).filter(
    (t) => t.projectId !== project || t.datasetId !== MARTS_DATASET,
  );
  if (outside.length > 0) {
    const names = outside.map((t) => `${t.projectId}.${t.datasetId}.${t.tableId}`).join(", ");
    throw new QueryRejectedError(`Only tables in the ${MARTS_DATASET} dataset can be queried. Not allowed: ${names}`);
  }

  const estimatedBytes = Number(stats.totalBytesProcessed ?? 0);
  if (estimatedBytes > MAX_BYTES_BILLED) {
    throw new QueryRejectedError(
      `Query would scan ${(estimatedBytes / 1024 / 1024).toFixed(1)} MiB, over the ${MAX_BYTES_BILLED / 1024 / 1024} MiB limit. Select fewer columns or filter more.`,
    );
  }

  // Real run. maximumBytesBilled is enforced by BigQuery itself, as a backstop to the dry run.
  const [job] = await bq.createQueryJob({
    ...baseOptions,
    maximumBytesBilled: String(MAX_BYTES_BILLED),
    jobTimeoutMs: QUERY_TIMEOUT_MS,
    labels: { app: "exoplanet-mcp" },
  });

  const [rows, , response] = await job.getQueryResults({ maxResults: rowLimit, autoPaginate: false });
  const [metadata] = await job.getMetadata();
  const totalRows = Number(response?.totalRows ?? rows.length);

  return {
    rows: toPlainJson(rows) as unknown[],
    row_count_returned: rows.length,
    total_rows: totalRows,
    truncated: totalRows > rows.length,
    bytes_billed: Number(metadata?.statistics?.query?.totalBytesBilled ?? 0),
  };
}
