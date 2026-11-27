# One-time: create the GitHub repo, push main, set the Actions secret and variable,
# then trigger a test run. Run from any folder in a terminal where `gh auth status`
# shows the repo owner's account with the `workflow` scope.
$ErrorActionPreference = 'Stop'

$Repo    = 'EduPucheta/exoplanet-data-mcp'
$RepoDir = 'D:\Gihub\exoplanet-data-mcp'
$Project = 'exoplanet-data-mcp-26005'
$KeyFile = "$HOME\.gcp\exoplanet-dbt-runner.json"

gh repo create $Repo --public --description 'NASA exoplanet data: Python ingestion to BigQuery, dbt models, and a read-only MCP server on Vercel'
git -C $RepoDir push -u origin main

# The key is piped straight into gh, which encrypts it before upload. It is never printed.
Get-Content $KeyFile -Raw | gh secret set GCP_SA_KEY --repo $Repo
gh variable set GCP_PROJECT_ID --repo $Repo --body $Project

gh workflow run pipeline.yml --repo $Repo
Write-Host "Done. Watch the run: https://github.com/$Repo/actions"
