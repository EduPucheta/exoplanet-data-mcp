{#
    By default dbt builds custom schemas as <target_schema>_<custom_schema>,
    which would give us "staging_marts". This override uses the custom schema
    name as-is, so models land exactly in the staging and marts datasets.
#}
{% macro generate_schema_name(custom_schema_name, node) -%}
    {%- if custom_schema_name is none -%}
        {{ target.schema }}
    {%- else -%}
        {{ custom_schema_name | trim }}
    {%- endif -%}
{%- endmacro %}
