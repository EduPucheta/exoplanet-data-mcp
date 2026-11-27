"""Load NASA Exoplanet Archive tables into BigQuery's raw dataset.

Each run appends a full snapshot of each table, tagged with the same
_loaded_at timestamp. Raw tables are partitioned by the day of _loaded_at
and old partitions expire automatically, so history is kept but bounded.

Raw keeps the data as the API returns it: dates stay as strings and column
names are unchanged. Cleaning and casting happen in dbt staging models.

Usage:
    python ingestion/load_exoplanets.py            # load everything
    python ingestion/load_exoplanets.py --dry-run  # fetch and validate, don't load

Env vars (read from .env locally, from secrets in GitHub Actions):
    GCP_PROJECT_ID, BQ_LOCATION, GOOGLE_APPLICATION_CREDENTIALS
"""

from __future__ import annotations

import argparse
import logging
import os
import sys
from dataclasses import dataclass
from datetime import datetime, timezone

import requests
from dotenv import load_dotenv
from google.cloud import bigquery

TAP_URL = "https://exoplanetarchive.ipac.caltech.edu/TAP/sync"
RAW_DATASET = "raw"
PARTITION_EXPIRATION_DAYS = 60

# TAP datatypes -> BigQuery types
TYPE_MAP = {"char": "STRING", "varchar": "STRING", "int": "INT64", "long": "INT64", "double": "FLOAT64", "float": "FLOAT64"}

log = logging.getLogger("load_exoplanets")


@dataclass(frozen=True)
class SourceTable:
    tap_table: str  # table name in the archive
    bq_table: str  # table name in BigQuery raw
    description: str
    columns: tuple[str, ...]


TABLES = (
    SourceTable(
        tap_table="ps",
        bq_table="planetary_systems",
        description="NASA Exoplanet Archive Planetary Systems (ps): one row per planet per published solution.",
        columns=(
            "pl_name", "hostname", "default_flag", "soltype", "pl_refname", "pl_pubdate", "releasedate", "rowupdate",
            "disc_year", "discoverymethod", "disc_facility", "pl_controv_flag",
            "pl_orbper", "pl_orbsmax", "pl_orbeccen", "pl_rade", "pl_bmasse", "pl_insol", "pl_eqt",
            "sy_snum", "sy_pnum", "sy_dist", "st_refname", "st_teff", "st_rad", "st_mass", "ra", "dec",
        ),
    ),
    SourceTable(
        tap_table="stellarhosts",
        bq_table="stellar_hosts",
        description="NASA Exoplanet Archive Stellar Hosts: one row per host star per published solution.",
        columns=(
            "hostname", "sy_name", "st_refname", "st_spectype", "st_teff", "st_rad", "st_mass", "st_met", "st_logg",
            "st_age", "st_lum", "sy_snum", "sy_pnum", "sy_dist", "ra", "dec", "sy_vmag", "sy_kmag", "sy_gaiamag",
            "gaia_dr3_id", "tic_id", "hd_name", "hip_name", "cb_flag",
        ),
    ),
)


def tap_query(adql: str) -> list[dict]:
    """Run a synchronous ADQL query against the archive and return rows as dicts."""
    resp = requests.get(TAP_URL, params={"query": adql, "format": "json"}, timeout=300)
    resp.raise_for_status()
    return resp.json()


def build_schema(table: SourceTable) -> list[bigquery.SchemaField]:
    """Read column types from the archive's TAP_SCHEMA so BigQuery gets explicit types, not autodetect."""
    cols = ", ".join(f"'{c}'" for c in table.columns)
    rows = tap_query(
        f"select column_name, datatype, description from TAP_SCHEMA.columns "
        f"where table_name = '{table.tap_table}' and column_name in ({cols})"
    )
    meta = {r["column_name"]: r for r in rows}
    missing = set(table.columns) - meta.keys()
    if missing:
        raise RuntimeError(f"{table.tap_table}: columns not found in archive: {sorted(missing)}")

    fields = [
        bigquery.SchemaField(c, TYPE_MAP[meta[c]["datatype"]], description=(meta[c].get("description") or "")[:1024])
        for c in table.columns
    ]
    fields.append(bigquery.SchemaField("_loaded_at", "TIMESTAMP", mode="REQUIRED", description="When this snapshot was loaded (UTC). Same value for every row of a run."))
    return fields


def fetch(table: SourceTable) -> list[dict]:
    rows = tap_query(f"select {', '.join(table.columns)} from {table.tap_table}")
    expected = tap_query(f"select count(*) as n from {table.tap_table}")[0]["n"]
    if not rows:
        raise RuntimeError(f"{table.tap_table}: API returned 0 rows")
    if len(rows) != expected:
        raise RuntimeError(f"{table.tap_table}: fetched {len(rows)} rows but the archive reports {expected}")
    return rows


def ensure_table(client: bigquery.Client, table: SourceTable, schema: list[bigquery.SchemaField]) -> str:
    """Create the raw table if needed: day-partitioned on _loaded_at with partition expiration."""
    table_id = f"{client.project}.{RAW_DATASET}.{table.bq_table}"
    bq_table = bigquery.Table(table_id, schema=schema)
    bq_table.description = table.description
    bq_table.time_partitioning = bigquery.TimePartitioning(
        type_=bigquery.TimePartitioningType.DAY,
        field="_loaded_at",
        expiration_ms=PARTITION_EXPIRATION_DAYS * 24 * 60 * 60 * 1000,
    )
    client.create_table(bq_table, exists_ok=True)
    return table_id


def load(client: bigquery.Client, table_id: str, schema: list[bigquery.SchemaField], rows: list[dict]) -> None:
    job_config = bigquery.LoadJobConfig(
        schema=schema,
        write_disposition=bigquery.WriteDisposition.WRITE_APPEND,
        # Lets new columns be added to TABLES later without recreating the raw table.
        schema_update_options=[bigquery.SchemaUpdateOption.ALLOW_FIELD_ADDITION],
    )
    # Load jobs are free in BigQuery (unlike streaming inserts), so this costs nothing.
    client.load_table_from_json(rows, table_id, job_config=job_config).result()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--dry-run", action="store_true", help="fetch and validate, but don't write to BigQuery")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    load_dotenv()

    project = os.environ["GCP_PROJECT_ID"]
    location = os.environ.get("BQ_LOCATION", "US")
    loaded_at = datetime.now(timezone.utc).isoformat()

    client = None if args.dry_run else bigquery.Client(project=project, location=location)

    for table in TABLES:
        schema = build_schema(table)
        rows = fetch(table)
        for r in rows:
            r["_loaded_at"] = loaded_at
        log.info("%s: fetched %d rows, %d columns", table.tap_table, len(rows), len(schema))

        if args.dry_run:
            continue
        table_id = ensure_table(client, table, schema)
        load(client, table_id, schema, rows)
        log.info("%s: loaded into %s (snapshot %s)", table.tap_table, table_id, loaded_at)

    return 0


if __name__ == "__main__":
    sys.exit(main())
