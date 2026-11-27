# Exoplanet Data MCP

An end-to-end analytics engineering project. It ingests NASA's confirmed exoplanet data into BigQuery, models it with dbt, and exposes the modeled data to AI assistants through a read-only MCP server deployed on Vercel.

## Architecture

```mermaid
flowchart LR
    A[NASA Exoplanet Archive<br/>TAP API] -->|Python script<br/>GitHub Action, scheduled| B[(BigQuery<br/>raw)]
    B -->|dbt staging models| C[(BigQuery<br/>staging)]
    C -->|dbt mart models| D[(BigQuery<br/>marts)]
    D -->|read-only service account| E[MCP server<br/>Next.js on Vercel]
    F[dbt manifest.json] --> E
    E --> G[Claude<br/>custom connector]
```

| Layer | Tool | What it does |
|---|---|---|
| Ingestion | Python + GitHub Actions | Pulls planet and host star data from the NASA Exoplanet Archive and loads it into `raw` |
| Transformation | dbt platform (dbt v2 / Fusion), weekly job | Cleans and renames in `staging`, builds analysis-ready tables in `marts`, with tests and docs. Runs Fridays 13:00 UTC, an hour after ingestion |
| Serving | Next.js + `mcp-handler` + `@modelcontextprotocol/sdk` | MCP tools to browse the dbt catalog and run safe, capped SELECTs on the marts |

## Repo layout

```
ingestion/    Python loader and its requirements
dbt/          dbt project (sources, staging, marts, tests, docs)
mcp-server/   Next.js app that hosts the MCP endpoint
.github/      GitHub Actions workflows (scheduled ingestion)
```

## Try it

The MCP endpoint is live at `https://exoplanet-data-mcp.vercel.app/api/mcp` (Streamable HTTP, no login).

- **Claude (web or desktop):** Settings → Connectors → Add custom connector, paste the URL above.
- **Claude Code:** `claude mcp add --transport http exoplanets https://exoplanet-data-mcp.vercel.app/api/mcp`

Then ask things like "Which discovery method found the most planets each year?" or "List the temperate, likely rocky planets closest to Earth."

## MCP tools

| Tool | Description |
|---|---|
| `list_models` | Lists the dbt marts with their descriptions, read from `manifest.json` |
| `describe_model` | Columns, types, docs and tests for one model |
| `run_query` | Read-only `SELECT` against the marts only, with a row limit and a `maximumBytesBilled` cap |
| `get_lineage` | Upstream dependencies of a model, from the manifest |

## Cost

The project is designed to run at $0 on the BigQuery free tier (1 TB of queries and 10 GB of storage per month):

- The source data is small (thousands of rows).
- Every query issued by the MCP server sets `maximumBytesBilled`.
- The GCP project has a $1 budget alert.
- Vercel Hobby and GitHub Actions on a public repo are free.

## Security

- No credentials in the repo. Service account keys are stored as GitHub Actions secrets (ingestion, dbt) and Vercel environment variables (MCP server).
- Two service accounts with least privilege:
  - `dbt-runner`: writes to `raw`, `staging` and `marts`.
  - `mcp-reader`: read-only on `marts`, and may run query jobs.
- `run_query` rejects anything that isn't a single `SELECT`, and only allows the `marts` dataset.

## Status

- [x] Repo structure
- [x] GCP setup
- [x] Ingestion
- [x] dbt models and tests
- [x] MCP server (local)
- [x] MCP server (Vercel)
- [x] Claude custom connector
