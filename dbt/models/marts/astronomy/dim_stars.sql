{{
    config(
        cluster_by=['spectral_class']
    )
}}

with

selected_solution as (
    select * from {{ ref('int_stars__selected_solution') }}
),

confirmed_planets as (
    select host_name, count(*) as confirmed_planet_count
    from {{ ref('stg_nasa_exoplanet_archive__planetary_systems') }}
    where is_default_solution
    group by host_name
),

final as (
    select
        selected_solution.host_name,
        selected_solution.system_name,

        selected_solution.spectral_type,
        -- Most stars have no published spectral type, so fall back to the class implied by
        -- temperature (Harvard classification boundaries).
        case
            when upper(left(selected_solution.spectral_type, 1)) in ('O', 'B', 'A', 'F', 'G', 'K', 'M')
                then upper(left(selected_solution.spectral_type, 1))
            when selected_solution.effective_temperature_k >= 30000 then 'O'
            when selected_solution.effective_temperature_k >= 10000 then 'B'
            when selected_solution.effective_temperature_k >= 7500 then 'A'
            when selected_solution.effective_temperature_k >= 6000 then 'F'
            when selected_solution.effective_temperature_k >= 5200 then 'G'
            when selected_solution.effective_temperature_k >= 3700 then 'K'
            when selected_solution.effective_temperature_k >= 2400 then 'M'
        end as spectral_class,
        case
            when upper(left(selected_solution.spectral_type, 1)) in ('O', 'B', 'A', 'F', 'G', 'K', 'M')
                then 'spectral_type'
            when selected_solution.effective_temperature_k >= 2400 then 'temperature'
        end as spectral_class_source,

        selected_solution.effective_temperature_k,
        selected_solution.radius_solar,
        selected_solution.mass_solar,
        selected_solution.metallicity_dex,
        selected_solution.surface_gravity_log_cgs,
        selected_solution.age_gyr,
        selected_solution.luminosity_log_solar,

        selected_solution.distance_pc,
        selected_solution.distance_pc * 3.26156 as distance_light_years,
        selected_solution.ra_deg,
        selected_solution.dec_deg,
        selected_solution.v_magnitude,

        selected_solution.system_star_count,
        selected_solution.is_circumbinary_system,
        coalesce(confirmed_planets.confirmed_planet_count, 0) as confirmed_planet_count,

        selected_solution.gaia_dr3_id,
        selected_solution.tic_id,
        selected_solution.hd_name,
        selected_solution.hip_name,

        selected_solution.reference_name as stellar_reference_name,
        selected_solution.reference_url as stellar_reference_url,
        selected_solution.available_solution_count,
        selected_solution.snapshot_loaded_at

    from selected_solution
    left join confirmed_planets
        on selected_solution.host_name = confirmed_planets.host_name
)

select * from final
