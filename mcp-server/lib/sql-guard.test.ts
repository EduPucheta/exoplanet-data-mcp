import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSelectOnly } from "./sql-guard.ts";

const allowed = [
  "select * from fct_planets",
  "SELECT planet_name FROM marts.fct_planets LIMIT 5;",
  "with x as (select 1 as a) select a from x",
  "(select 1)",
  "select * from fct_planets where planet_name = 'update; drop table x'", // keywords inside strings are fine
  "select created_at_like_column, dataset_size from t", // keywords inside identifiers are fine
  "-- just a comment\nselect 1",
];

const rejected = [
  "",
  "   ;  ",
  "delete from marts.fct_planets where true",
  "drop table marts.fct_planets",
  "select 1; drop table marts.fct_planets",
  "insert into marts.x select 1",
  "create temp table x as select 1",
  "declare x int64; select x",
  "select 1 /* comment */ ; select 2",
  "merge marts.x t using y s on true when matched then delete",
  "export data options(uri='gs://x/*') as select 1",
  "call some_procedure()",
  "show tables",
];

for (const sql of allowed) {
  test(`allows: ${JSON.stringify(sql)}`, () => {
    assert.equal(checkSelectOnly(sql).ok, true);
  });
}

for (const sql of rejected) {
  test(`rejects: ${JSON.stringify(sql)}`, () => {
    assert.equal(checkSelectOnly(sql).ok, false);
  });
}
