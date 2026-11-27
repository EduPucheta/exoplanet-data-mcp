{#
    Where each model's dataset comes from.

    - prod target: the custom schema as-is, so models land exactly in `staging` and `marts`.
      (dbt's default would be "<target_schema>_<custom_schema>", e.g. "staging_marts".)
    - any other target (local dev, the dbt platform IDE): prefix with the developer's own
      dataset, e.g. dbt_dev_staging and dbt_dev_marts, so development never overwrites prod.

    In dbt platform, the production job must use target name "prod" (job settings).
#}
{% macro generate_schema_name(custom_schema_name, node) -%}
    {%- if custom_schema_name is none -%}
        {{ target.schema }}
    {%- elif target.name == 'prod' -%}
        {{ custom_schema_name | trim }}
    {%- else -%}
        {{ target.schema }}_{{ custom_schema_name | trim }}
    {%- endif -%}
{%- endmacro %}
