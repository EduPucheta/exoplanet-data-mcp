-- The Stellar Hosts table has many published solutions per star and no "default" flag.
-- This model picks one solution per star, in this order of preference:
--   1. the stellar reference cited by the most of the star's planets (their default solutions),
--      so dim_stars agrees with the values fct_planets was computed from;
--   2. the solution with the most parameters filled in;
--   3. a deterministic tie-breaker (the solution id), so reruns always pick the same row.

with

stellar_solutions as (
    select * from {{ ref('stg_nasa_exoplanet_archive__stellar_hosts') }}
),

default_planet_solutions as (
    select host_name, star_reference_id
    from {{ ref('stg_nasa_exoplanet_archive__planetary_systems') }}
    where is_default_solution
),

reference_citations as (
    select
        host_name,
        star_reference_id,
        count(*) as citing_planet_count
    from default_planet_solutions
    where star_reference_id is not null
    group by host_name, star_reference_id
),

scored as (
    select
        stellar_solutions.*,
        coalesce(reference_citations.citing_planet_count, 0) as citing_planet_count,
        (
            if(stellar_solutions.spectral_type is null, 0, 1)
            + if(stellar_solutions.effective_temperature_k is null, 0, 1)
            + if(stellar_solutions.radius_solar is null, 0, 1)
            + if(stellar_solutions.mass_solar is null, 0, 1)
            + if(stellar_solutions.metallicity_dex is null, 0, 1)
            + if(stellar_solutions.surface_gravity_log_cgs is null, 0, 1)
            + if(stellar_solutions.age_gyr is null, 0, 1)
            + if(stellar_solutions.luminosity_log_solar is null, 0, 1)
        ) as filled_parameter_count
    from stellar_solutions
    left join reference_citations
        on stellar_solutions.host_name = reference_citations.host_name
        and stellar_solutions.reference_id = reference_citations.star_reference_id
),

ranked as (
    select
        *,
        row_number() over (
            partition by host_name
            order by citing_planet_count desc, filled_parameter_count desc, star_solution_id
        ) as solution_rank,
        count(*) over (partition by host_name) as available_solution_count
    from scored
)

select
    * except (solution_rank),
    citing_planet_count > 0 as is_cited_by_planet_solution
from ranked
where solution_rank = 1
