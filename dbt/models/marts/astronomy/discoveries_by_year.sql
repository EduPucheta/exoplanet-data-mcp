-- Small pre-aggregated table: planets discovered per year and method, with running totals.

with

planets as (
    select * from {{ ref('fct_planets') }}
    where discovery_year is not null
),

per_year_method as (
    select
        discovery_year,
        discovery_method,
        count(*) as planets_discovered,
        countif(size_class in ('Earth-size', 'Super-Earth')) as small_planets_discovered,
        countif(is_temperate) as temperate_planets_discovered
    from planets
    group by discovery_year, discovery_method
),

final as (
    select
        discovery_year,
        discovery_method,
        planets_discovered,
        small_planets_discovered,
        temperate_planets_discovered,

        safe_divide(
            planets_discovered,
            sum(planets_discovered) over (partition by discovery_year)
        ) as share_of_year,

        sum(planets_discovered) over (
            partition by discovery_method
            order by discovery_year
            rows between unbounded preceding and current row
        ) as cumulative_planets_by_method

    from per_year_method
)

select * from final
