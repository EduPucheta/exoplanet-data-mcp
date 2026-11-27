{{
    config(
        cluster_by=['planet_name']
    )
}}

-- Every published solution for every confirmed planet: who measured what, and when.
-- Useful to see how estimates of a planet's radius or mass changed across papers.

with

planet_solutions as (
    select * from {{ ref('stg_nasa_exoplanet_archive__planetary_systems') }}
),

final as (
    select
        planet_solution_id,
        planet_name,
        host_name,
        is_default_solution,
        solution_type,

        reference_name,
        reference_url,
        publication_month,
        released_on,

        orbital_period_days,
        semi_major_axis_au,
        orbital_eccentricity,
        radius_earth,
        mass_earth,
        insolation_earth_flux,
        equilibrium_temperature_k,

        star_effective_temperature_k,
        star_radius_solar,
        star_mass_solar,

        -- 1 = earliest publication for this planet. Null publication months sort last.
        row_number() over (
            partition by planet_name
            order by publication_month nulls last, planet_solution_id
        ) as publication_sequence,

        snapshot_loaded_at

    from planet_solutions
)

select * from final
