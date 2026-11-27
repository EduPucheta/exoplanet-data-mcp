import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { bigquery } from "./bigquery";
import { catalog, findMart, martNames, upstreamLineage } from "./catalog";
import { DEFAULT_ROW_LIMIT, MARTS_DATASET, MAX_BYTES_BILLED, MAX_ROW_LIMIT } from "./config";
import { QueryRejectedError, runReadOnlyQuery } from "./query";

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

function json(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

function error(message: string) {
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

function unknownModel(name: string) {
  return error(`Unknown model "${name}". Available marts: ${martNames().join(", ")}. Use list_models to see them.`);
}

export function registerTools(server: McpServer) {
  server.registerTool(
    "list_models",
    {
      title: "List dbt marts",
      description:
        "Lists the analysis-ready dbt mart tables (NASA exoplanet data in BigQuery) with their descriptions. Start here to see what data is available.",
      annotations: readOnly,
    },
    async () =>
      json({
        dbt_project: catalog.dbt_project,
        dataset: MARTS_DATASET,
        models: catalog.marts.map((m) => ({
          name: m.name,
          description: m.description,
          materialized: m.materialized,
          column_count: m.columns.length,
          test_count: m.tests.length,
        })),
      }),
  );

  server.registerTool(
    "describe_model",
    {
      title: "Describe a dbt mart",
      description:
        "Returns one mart's columns (name, BigQuery type, description), the dbt tests on it, its partitioning and clustering, and its current row count.",
      inputSchema: z.object({
        model_name: z.string().describe("Mart name from list_models, e.g. fct_planets"),
      }),
      annotations: readOnly,
    },
    async ({ model_name }) => {
      const mart = findMart(model_name);
      if (!mart) return unknownModel(model_name);

      // Column types and row counts come live from BigQuery table metadata (a free API call,
      // not a query). Descriptions and tests come from the dbt manifest.
      const [metadata] = await bigquery().dataset(MARTS_DATASET).table(mart.name).getMetadata();
      const docs = new Map(mart.columns.map((c) => [c.name, c.description]));
      const fields = (metadata.schema?.fields ?? []) as { name: string; type: string; mode?: string; description?: string }[];

      return json({
        name: mart.name,
        table: `${MARTS_DATASET}.${mart.name}`,
        description: mart.description,
        row_count: Number(metadata.numRows ?? 0),
        size_bytes: Number(metadata.numBytes ?? 0),
        last_modified: metadata.lastModifiedTime ? new Date(Number(metadata.lastModifiedTime)).toISOString() : null,
        partitioning: metadata.rangePartitioning ?? metadata.timePartitioning ?? null,
        clustering: metadata.clustering?.fields ?? null,
        columns: fields.map((f) => ({
          name: f.name,
          type: f.type,
          mode: f.mode ?? "NULLABLE",
          description: docs.get(f.name) || f.description || "",
          tests: mart.tests.filter((t) => t.column === f.name).map(({ column: _c, ...t }) => t),
        })),
        model_tests: mart.tests.filter((t) => t.column === null),
      });
    },
  );

  server.registerTool(
    "run_query",
    {
      title: "Run a read-only SQL query",
      description: [
        `Runs a single BigQuery Standard SQL SELECT against the ${MARTS_DATASET} dataset and returns rows as JSON.`,
        `Unqualified table names resolve to ${MARTS_DATASET}, e.g. "select * from fct_planets".`,
        `Only SELECT is allowed and only ${MARTS_DATASET} tables can be read.`,
        `Each query may scan at most ${MAX_BYTES_BILLED / 1024 / 1024} MiB. Results are capped at row_limit rows.`,
        "Use describe_model first to learn the column names.",
      ].join(" "),
      inputSchema: z.object({
        sql: z.string().min(1).describe("A single SELECT statement in BigQuery Standard SQL"),
        row_limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_ROW_LIMIT)
          .default(DEFAULT_ROW_LIMIT)
          .describe(`Maximum rows to return (default ${DEFAULT_ROW_LIMIT}, max ${MAX_ROW_LIMIT})`),
      }),
      annotations: readOnly,
    },
    async ({ sql, row_limit }) => {
      try {
        return json(await runReadOnlyQuery(sql, row_limit));
      } catch (e) {
        if (e instanceof QueryRejectedError) return error(`Query rejected: ${e.message}`);
        // BigQuery errors (syntax, unknown column, byte limit) are safe to show and help fix the query.
        return error(`BigQuery error: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
  );

  server.registerTool(
    "get_lineage",
    {
      title: "Get upstream lineage",
      description:
        "Returns everything a dbt model depends on: intermediate and staging models and raw sources, with their depth and the dependency edges. Read from the dbt manifest.",
      inputSchema: z.object({
        model_name: z.string().describe("Model name, e.g. fct_planets"),
      }),
      annotations: readOnly,
    },
    async ({ model_name }) => {
      const lineage = upstreamLineage(model_name);
      return lineage ? json(lineage) : unknownModel(model_name);
    },
  );
}
