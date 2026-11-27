-- Singular test: the archive promises exactly one default solution per planet.
-- fct_planets depends on that, so any planet with zero or several defaults fails the build.
-- A test passes when this query returns no rows.

select
    planet_name,
    countif(is_default_solution) as default_solution_count
from {{ ref('stg_nasa_exoplanet_archive__planetary_systems') }}
group by planet_name
having countif(is_default_solution) != 1
