// Calls every tool on a running MCP server over Streamable HTTP and checks the answers.
// Plain JSON-RPC with fetch, so you can see exactly what an MCP client sends.
//
// Usage: node scripts/smoke-test.mjs [url]   (default http://localhost:3000/api/mcp)

const url = process.argv[2] ?? "http://localhost:3000/api/mcp";
let nextId = 1;
let failures = 0;

async function rpc(method, params) {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method}: HTTP ${res.status} ${text.slice(0, 300)}`);
  // The server may answer as plain JSON or as a one-event SSE stream.
  const payload = text.trim().startsWith("{")
    ? text
    : text.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).join("");
  const msg = JSON.parse(payload);
  if (msg.error) throw new Error(`${method}: ${JSON.stringify(msg.error)}`);
  return msg.result;
}

async function callTool(name, args = {}) {
  const result = await rpc("tools/call", { name, arguments: args });
  const text = result.content?.map((c) => c.text).join("\n") ?? "";
  return { isError: Boolean(result.isError), text, data: result.isError ? null : JSON.parse(text) };
}

function check(label, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
}

const init = await rpc("initialize", {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "smoke-test", version: "1.0.0" },
});
check("initialize", init.serverInfo?.name === "exoplanet-data", `${init.serverInfo?.name} / protocol ${init.protocolVersion}`);

const tools = await rpc("tools/list", {});
const toolNames = tools.tools.map((t) => t.name).sort();
check("tools/list has the 4 tools", toolNames.join() === "describe_model,get_lineage,list_models,run_query", toolNames.join(", "));

const list = await callTool("list_models");
check("list_models", list.data?.models?.length === 4, list.data?.models?.map((m) => m.name).join(", "));

const desc = await callTool("describe_model", { model_name: "fct_planets" });
const radius = desc.data?.columns?.find((c) => c.name === "radius_earth");
check("describe_model fct_planets", desc.data?.row_count > 6000 && radius?.type === "FLOAT", `${desc.data?.row_count} rows, radius_earth ${radius?.type}, partitioning ${JSON.stringify(desc.data?.partitioning?.field)}`);

const unknown = await callTool("describe_model", { model_name: "stg_nasa_exoplanet_archive__planetary_systems" });
check("describe_model refuses non-mart", unknown.isError, unknown.text.slice(0, 80));

const lineage = await callTool("get_lineage", { model_name: "dim_stars" });
check("get_lineage dim_stars", lineage.data?.upstream?.some((n) => n.resource_type === "source"), lineage.data?.upstream?.map((n) => `${n.name}@${n.depth}`).join(", "));

const query = await callTool("run_query", {
  sql: "select size_class, count(*) as planets from fct_planets group by 1 order by 2 desc",
  row_limit: 3,
});
check("run_query with row_limit", query.data?.row_count_returned === 3 && query.data?.truncated === true, `${query.data?.total_rows} total rows, ${query.data?.bytes_billed} bytes billed`);

const rejections = {
  "DML": "delete from fct_planets where true",
  "two statements": "select 1; select 2",
  "other dataset": "select * from staging.stg_nasa_exoplanet_archive__planetary_systems limit 1",
  "public dataset": "select * from `bigquery-public-data.samples.shakespeare` limit 1",
  "raw dataset": "select * from raw.planetary_systems limit 1",
};
for (const [label, sql] of Object.entries(rejections)) {
  const r = await callTool("run_query", { sql });
  check(`run_query rejects ${label}`, r.isError, r.text.slice(0, 110));
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
