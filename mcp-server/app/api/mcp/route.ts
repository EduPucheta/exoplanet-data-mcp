import { createMcpHandler } from "mcp-handler";
import { registerTools } from "@/lib/tools";

// The BigQuery client needs Node.js APIs, so this route can't run on the Edge runtime.
export const runtime = "nodejs";
export const maxDuration = 60;

const handler = createMcpHandler(registerTools, {
  serverInfo: { name: "exoplanet-data", version: "1.0.0" },
  instructions:
    "Read-only access to NASA Exoplanet Archive data modeled with dbt in BigQuery. " +
    "Call list_models first, then describe_model for column names, then run_query with a SELECT. " +
    "get_lineage shows how a table is built.",
});

export { handler as GET, handler as POST, handler as DELETE };
