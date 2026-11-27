# GCP setup

One-time setup for the BigQuery side of the project. All commands are PowerShell.

## 0. Install the Google Cloud CLI and log in

```powershell
winget install Google.CloudSDK
```

Open a new terminal so `gcloud` and `bq` are on the PATH, then:

```powershell
gcloud init
```

`gcloud init` opens a browser to log in with your Google account. When it asks for a project, choose "Create a new project" or skip, because step 1 creates one.

Also log in for "application default credentials". That's what Python and dbt use when they run on your machine as you:

```powershell
gcloud auth application-default login
```

## 1. Project

Project IDs are global across all of Google Cloud, so add a suffix to make it unique.

```powershell
$PROJECT = "exoplanet-data-mcp-$((Get-Random -Maximum 99999))"
gcloud projects create $PROJECT --name="Exoplanet Data MCP"
gcloud config set project $PROJECT
$PROJECT   # write this down, you'll need it in .env, GitHub and Vercel
```

## 2. Billing and a $1 budget alert

The project needs a billing account so tables don't expire and dbt can use MERGE. Usage stays inside the free tier.

```powershell
gcloud billing accounts list
$BILLING = "XXXXXX-XXXXXX-XXXXXX"   # the ACCOUNT_ID from the list above
gcloud billing projects link $PROJECT --billing-account=$BILLING
```

Budget alert: you get an email at 50% and 100% of $1.

```powershell
gcloud services enable billingbudgets.googleapis.com
gcloud billing budgets create --billing-account=$BILLING --display-name="exoplanet-data-mcp" --budget-amount=1USD --threshold-rule=percent=0.5 --threshold-rule=percent=1.0 --filter-projects="projects/$PROJECT"
```

A budget alert only sends email. It does not stop spending. The real guardrails are the `maximumBytesBilled` caps in dbt and the MCP server.

## 3. Enable BigQuery and create the datasets

```powershell
gcloud services enable bigquery.googleapis.com iam.googleapis.com
bq --location=US mk --dataset --description "Raw data as loaded from the NASA Exoplanet Archive" "${PROJECT}:raw"
bq --location=US mk --dataset --description "dbt staging models: cleaned and renamed, 1:1 with sources" "${PROJECT}:staging"
bq --location=US mk --dataset --description "dbt marts: analysis-ready tables exposed through the MCP server" "${PROJECT}:marts"
```

All three datasets must be in the same location, because BigQuery can't join across locations.

## 4. Service accounts

Two identities, each with only the access it needs (least privilege):

| Service account | Used by | Project role | Dataset roles |
|---|---|---|---|
| `dbt-runner` | Ingestion script, dbt (GitHub Actions) | `bigquery.jobUser` (run jobs) | `bigquery.dataEditor` on raw, staging, marts |
| `mcp-reader` | MCP server (Vercel) | `bigquery.jobUser` (run queries) | `bigquery.dataViewer` on marts only |

`jobUser` lets an account run jobs, and is billed to this project. It doesn't grant access to any data. Data access comes from the dataset roles.

```powershell
gcloud iam service-accounts create dbt-runner --display-name="dbt + ingestion runner"
gcloud iam service-accounts create mcp-reader --display-name="MCP server, read-only on marts"

$DBT_SA = "dbt-runner@$PROJECT.iam.gserviceaccount.com"
$MCP_SA = "mcp-reader@$PROJECT.iam.gserviceaccount.com"

gcloud projects add-iam-policy-binding $PROJECT --member="serviceAccount:$DBT_SA" --role="roles/bigquery.jobUser" --condition=None
gcloud projects add-iam-policy-binding $PROJECT --member="serviceAccount:$MCP_SA" --role="roles/bigquery.jobUser" --condition=None
```

Dataset-level grants use BigQuery's SQL `GRANT` statement:

```powershell
bq query --use_legacy_sql=false "GRANT ``roles/bigquery.dataEditor`` ON SCHEMA ``$PROJECT``.raw TO 'serviceAccount:$DBT_SA'"
bq query --use_legacy_sql=false "GRANT ``roles/bigquery.dataEditor`` ON SCHEMA ``$PROJECT``.staging TO 'serviceAccount:$DBT_SA'"
bq query --use_legacy_sql=false "GRANT ``roles/bigquery.dataEditor`` ON SCHEMA ``$PROJECT``.marts TO 'serviceAccount:$DBT_SA'"
bq query --use_legacy_sql=false "GRANT ``roles/bigquery.dataViewer`` ON SCHEMA ``$PROJECT``.marts TO 'serviceAccount:$MCP_SA'"
```

(In PowerShell a doubled backtick ` `` ` produces one literal backtick, which BigQuery needs around the role and project names.)

## 5. Keys

Keys go in a folder outside the repo, so they can't be committed by accident.

```powershell
New-Item -ItemType Directory -Force "$HOME\.gcp" | Out-Null
gcloud iam service-accounts keys create "$HOME\.gcp\exoplanet-dbt-runner.json" --iam-account=$DBT_SA
gcloud iam service-accounts keys create "$HOME\.gcp\exoplanet-mcp-reader.json" --iam-account=$MCP_SA
```

Later these keys go into GitHub Actions secrets (`dbt-runner`) and Vercel environment variables (`mcp-reader`). After that, you can delete the local `mcp-reader` file.

If key creation fails with `iam.disableServiceAccountKeyCreation`, your account is under an organization policy that blocks keys. Use a personal Google account, or ask and we'll switch GitHub Actions to Workload Identity Federation (keyless).

## 6. Verify

```powershell
bq ls --project_id=$PROJECT
gcloud iam service-accounts list
```

You should see the `raw`, `staging` and `marts` datasets and both service accounts.
