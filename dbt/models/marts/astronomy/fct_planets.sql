{{
    config(
        partition_by={
            'field': 'discovery_year',
            'data_type': 'int64',
            'range': {'start': 1989, 'end': 2041, 'interval': 1}
        },
        cluster_by=['discovery_method', 'host_name']
    )
}}

-- Partitioning note: this table is only a few MB, far below the ~1 GB per partition where
-- partitioning starts paying off. It is here to demonstrate integer-range partitioning:
-- a query filtered on discovery_year only scans the matching partitions.

with

planet_solutions as (
    select * from {{ ref('stg_nasa_exoplanet_archive__planetary_systems') }}
),

default_solutions as (
    select * from planet_solutions
    where is_default_solution
),

solution_counts as (
    select planet_name, count(*) as published_solution_count
    from planet_solutions
    group by planet_name
),

final as (
    select
        default_solutions.planet_name,
        default_solutions.host_name,

        default_solutions.discovery_year,
        default_solutions.discovery_method,
        default_solutions.discovery_facility,
        default_solutions.is_controversial,

        default_solutions.orbital_period_days,
        default_solutions.semi_major_axis_au,
        default_solutions.orbital_eccentricity,
        default_solutions.radius_earth,
        default_solutions.mass_earth,
        default_solutions.insolation_earth_flux,
        default_solutions.equilibrium_temperature_k,

        -- Size classes as used by the Kepler mission.
        case
            when default_solutions.radius_earth is null then 'Unknown'
            when default_solutions.radius_earth < 1.25 then 'Earth-size'
            when default_solutions.radius_earth < 2 then 'Super-Earth'
            when default_solutions.radius_earth < 6 then 'Neptune-size'
            when default_solutions.radius_earth < 15 then 'Jupiter-size'
            else 'Larger than Jupiter'
        end as size_class,

        -- Rough proxy for the habitable zone: receives 0.25 to 2 times the light Earth gets.
        -- A real habitable-zone model depends on the star's temperature; this is a simplification.
        coalesce(default_solutions.insolation_earth_flux between 0.25 and 2, false) as is_temperate,

        -- Planets up to ~1.6 Earth radii are likely rocky (Rogers 2015).
        coalesce(default_solutions.radius_earth <= 1.6, false) as is_likely_rocky,

        default_solutions.system_planet_count,
        default_solutions.distance_pc,
        default_solutions.distance_pc * 3.26156 as distance_light_years,

        solution_counts.published_solution_count,
        default_solutions.reference_name as default_reference_name,
        default_solutions.reference_url as default_reference_url,
        default_solutions.snapshot_loaded_at

    from default_solutions
    inner join solution_counts
        on default_solutions.planet_name = solution_counts.planet_name
)

select * from final
