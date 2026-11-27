import { catalog } from "@/lib/catalog";

export default function Home() {
  return (
    <main>
      <h1>Exoplanet Data MCP</h1>
      <p>
        A read-only <a href="https://modelcontextprotocol.io">Model Context Protocol</a> server over NASA Exoplanet
        Archive data, ingested into BigQuery and modeled with dbt.
      </p>
      <p>
        MCP endpoint: <code>/api/mcp</code> (Streamable HTTP). Add the full URL to Claude as a custom connector.
      </p>

      <h2>Tools</h2>
      <ul>
        <li><code>list_models</code>: the dbt marts and their descriptions</li>
        <li><code>describe_model</code>: columns, types, docs and tests of one mart</li>
        <li><code>run_query</code>: a capped, read-only SELECT on the marts</li>
        <li><code>get_lineage</code>: what a model is built from</li>
      </ul>

      <h2>Marts</h2>
      <ul>
        {catalog.marts.map((m) => (
          <li key={m.name}>
            <code>{m.name}</code>: {m.description}
          </li>
        ))}
      </ul>

      <p>
        Source: <a href="https://github.com/EduPucheta/exoplanet-data-mcp">github.com/EduPucheta/exoplanet-data-mcp</a>
      </p>
    </main>
  );
}
