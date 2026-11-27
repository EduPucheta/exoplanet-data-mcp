# dbt platform setup

dbt runs as a scheduled job in dbt platform (free Developer plan). Ingestion stays in GitHub Actions, because dbt platform only runs dbt.

| Time (UTC, Fridays) | Where | What |
|---|---|---|
| 12:00 | GitHub Actions (`pipeline.yml`) | Load the NASA archive into `raw` |
| 13:00 | dbt platform job | `dbt source freshness`, `dbt build` into `staging` and `marts` |

If ingestion fails, the job's source freshness check warns after 8 days and errors after 15.

## 1. Account

In your personal dbt platform login, create a new account for this project (one project per Developer account), e.g. "Exoplanets". If the account menu has no option to create one, sign up again at getdbt.com with the same email and choose the Developer plan.

## 2. Project and connection

1. New project, name `exoplanets`.
2. Connection: **BigQuery**. Upload the `dbt-runner` key (`~/.gcp/exoplanet-dbt-runner.json`). That fills in the project ID. Under Optional settings set **Location** `US`, **Maximum bytes billed** `1000000000`, timeout `300`, retries `1` (the same guardrails as `profiles.yml`, which dbt platform doesn't read).
   - dbt v2 (Fusion) reads results through the BigQuery Storage API, so `dbt-runner` also needs `roles/bigquery.readSessionUser` on the project. Without it the connection test fails with "problem connecting to the BigQuery Storage API".
3. Development credentials: dataset `dbt_dev`. Your IDE runs then build into `dbt_dev_staging` and `dbt_dev_marts`, never into prod (see `macros/generate_schema_name.sql`).
4. Repository: **GitHub**, install the dbt GitHub app on the EduPucheta account, pick `EduPucheta/exoplanet-data-mcp`.
5. Project settings → **Project subdirectory**: `dbt`.

## 3. Production environment

- Type: **Deployment**, set as **Production**.
- dbt version: **Latest** (dbt Core 1.10 compatible).
- Deployment credentials: dataset `staging`.

## 4. Job

- Name: `weekly build`, environment Production.
- Commands:
  ```
  dbt source freshness
  dbt build
  ```
- **Generate docs on run**: on. This gives you hosted docs and the Catalog view.
- Advanced settings → **Target name**: `prod`. Required: the schema macro only writes to `staging` and `marts` when the target is `prod`. Any other name builds into `staging_staging` and `staging_marts`.
- Schedule: cron `0 13 * * 5`.

Run it once by hand, and check in BigQuery that `marts.fct_planets` was rebuilt (its last-modified time).

## 5. After the first green run

The dbt steps were removed from `.github/workflows/pipeline.yml` (2026-11-27), so dbt doesn't run twice. `ci.yml` stays: it still checks that `mcp-server/data/dbt-catalog.json` matches the dbt code.

## Fusion notes

- Source `loaded_at_field` and `freshness` must sit under `config:`. Fusion rejects them as top-level keys (dbt1060).
- `dbt-runner` needs `roles/bigquery.readSessionUser` (BigQuery Storage API).
- Fusion jobs update catalog metadata automatically; no `dbt docs generate` step needed.
