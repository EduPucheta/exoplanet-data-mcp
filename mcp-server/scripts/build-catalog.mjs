// Builds mcp-server/data/dbt-catalog.json from dbt's manifest.json.
//
// manifest.json is several MB and full of compiled SQL and internal config. The MCP
// server only needs the marts' docs and tests plus a small dependency graph for
// lineage, so this script keeps just that, with keys and arrays sorted, so that the
// output only changes when the dbt project changes. CI regenerates it and fails if
// the committed copy is stale.
//
// Usage (from mcp-server/):
//   npm run catalog                       # reads ../dbt/target/manifest.json
//   node scripts/build-catalog.mjs <path> # reads a manifest somewhere else

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const manifestPath = resolve(process.argv[2] ?? resolve(here, "../../dbt/target/manifest.json"));
const outputPath = resolve(here, "../data/dbt-catalog.json");

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const projectName = manifest.metadata.project_name;

const byName = (a, b) => a.name.localeCompare(b.name);

// --- Lineage graph: every model and source in this project -------------------------
const graph = {};

for (const [id, node] of Object.entries(manifest.nodes)) {
  if (node.resource_type !== "model" || node.package_name !== projectName) continue;
  graph[id] = {
    name: node.name,
    resource_type: "model",
    layer: node.fqn[1], // folder under models/: staging, intermediate, marts
    materialized: node.config.materialized,
    description: node.description,
    depends_on: [...node.depends_on.nodes].filter((d) => d.startsWith("model.") || d.startsWith("source.")).sort(),
  };
}

for (const [id, source] of Object.entries(manifest.sources)) {
  if (source.package_name !== projectName) continue;
  graph[id] = {
    name: `${source.source_name}.${source.name}`,
    resource_type: "source",
    layer: "raw",
    materialized: null,
    description: source.description,
    depends_on: [],
  };
}

// --- Tests, grouped by the model they test -----------------------------------------
const testsByModel = {};

for (const node of Object.values(manifest.nodes)) {
  if (node.resource_type !== "test") continue;
  const target = node.attached_node ?? node.depends_on.nodes.find((d) => d.startsWith("model."));
  if (!target) continue;

  const meta = node.test_metadata;
  const kwargs = meta?.kwargs ?? {};
  const details = {};
  if (kwargs.values) details.accepted_values = kwargs.values;
  if (kwargs.to) details.references = String(kwargs.to).replace(/^ref\(['"](.+)['"]\)$/, "$1");
  if (kwargs.field) details.references_column = kwargs.field;
  if (kwargs.combination_of_columns) details.columns = kwargs.combination_of_columns;

  (testsByModel[target] ??= []).push({
    name: meta ? (meta.namespace ? `${meta.namespace}.${meta.name}` : meta.name) : node.name,
    type: meta ? "generic" : "singular",
    column: node.column_name ?? null,
    severity: String(node.config.severity).toLowerCase(),
    ...(Object.keys(details).length ? { details } : {}),
  });
}

// --- Marts: what the MCP server exposes --------------------------------------------
const marts = Object.entries(manifest.nodes)
  .filter(([, n]) => n.resource_type === "model" && n.package_name === projectName && n.fqn[1] === "marts")
  .map(([id, n]) => ({
    unique_id: id,
    name: n.name,
    dataset: n.schema,
    description: n.description,
    materialized: n.config.materialized,
    partition_by: n.config.partition_by ?? null,
    cluster_by: n.config.cluster_by ?? null,
    columns: Object.values(n.columns)
      .map((c) => ({ name: c.name, description: c.description }))
      .sort(byName),
    tests: (testsByModel[id] ?? []).sort((a, b) =>
      `${a.column ?? ""}|${a.name}`.localeCompare(`${b.column ?? ""}|${b.name}`),
    ),
  }))
  .sort(byName);

const sortedGraph = Object.fromEntries(Object.keys(graph).sort().map((k) => [k, graph[k]]));

const catalog = { dbt_project: projectName, marts, graph: sortedGraph };

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, JSON.stringify(catalog, null, 2) + "\n");
console.log(`Wrote ${outputPath}: ${marts.length} marts, ${Object.keys(sortedGraph).length} lineage nodes`);
