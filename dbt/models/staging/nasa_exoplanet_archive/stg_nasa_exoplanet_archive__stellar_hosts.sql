with

-- Raw keeps every weekly snapshot; staging only exposes the latest one.
latest_snapshot as (
    select max(_loaded_at) as snapshot_loaded_at
    from {{ source('nasa_exoplanet_archive', 'stellar_hosts') }}
),

source as (
    select stellar_hosts.* except (_loaded_at)
    from {{ source('nasa_exoplanet_archive', 'stellar_hosts') }} as stellar_hosts
    inner join latest_snapshot
        on stellar_hosts._loaded_at = latest_snapshot.snapshot_loaded_at
),

-- About 14% of rows are exact duplicates. Drop them before building the key.
deduplicated as (
    select distinct * from source
),

renamed as (
    select
        -- No natural key: (hostname, st_refname) still repeats with different values.
        to_hex(md5(to_json_string(deduplicated))) as star_solution_id,

        hostname as host_name,
        sy_name as system_name,

        regexp_extract(st_refname, r'refstr=(\S+)') as reference_id,
        regexp_extract(st_refname, r'>([^<]+)</a>') as reference_name,
        regexp_extract(st_refname, r'href=(\S+)') as reference_url,

        nullif(trim(st_spectype), '') as spectral_type,
        st_teff as effective_temperature_k,
        st_rad as radius_solar,
        st_mass as mass_solar,
        st_met as metallicity_dex,
        st_logg as surface_gravity_log_cgs,
        st_age as age_gyr,
        st_lum as luminosity_log_solar,

        sy_snum as system_star_count,
        sy_pnum as system_planet_count,
        sy_dist as distance_pc,
        ra as ra_deg,
        dec as dec_deg,

        sy_vmag as v_magnitude,
        sy_kmag as k_magnitude,
        sy_gaiamag as gaia_magnitude,

        gaia_dr3_id,
        tic_id,
        hd_name,
        hip_name,
        cb_flag = 1 as is_circumbinary_system,

        latest_snapshot.snapshot_loaded_at

    from deduplicated
    cross join latest_snapshot
)

select * from renamed
