with

-- Raw keeps every weekly snapshot; staging only exposes the latest one.
latest_snapshot as (
    select max(_loaded_at) as snapshot_loaded_at
    from {{ source('nasa_exoplanet_archive', 'planetary_systems') }}
),

source as (
    select planetary_systems.* except (_loaded_at)
    from {{ source('nasa_exoplanet_archive', 'planetary_systems') }} as planetary_systems
    inner join latest_snapshot
        on planetary_systems._loaded_at = latest_snapshot.snapshot_loaded_at
),

-- The archive ships a few exact duplicate rows. Drop them before building the key.
deduplicated as (
    select distinct * from source
),

renamed as (
    select
        -- There is no natural key: one paper can publish several solutions for the same
        -- planet. After removing exact duplicates, the hash of the whole row is unique,
        -- and it stays stable across snapshots as long as the row's values don't change.
        to_hex(md5(to_json_string(deduplicated))) as planet_solution_id,

        pl_name as planet_name,
        hostname as host_name,
        default_flag = 1 as is_default_solution,
        soltype as solution_type,

        -- References arrive as HTML links: <a refstr=ID href=URL target=ref>Name</a>
        regexp_extract(pl_refname, r'refstr=(\S+)') as reference_id,
        regexp_extract(pl_refname, r'>([^<]+)</a>') as reference_name,
        regexp_extract(pl_refname, r'href=(\S+)') as reference_url,
        safe.parse_date('%Y-%m', left(pl_pubdate, 7)) as publication_month,
        safe.parse_date('%Y-%m-%d', left(releasedate, 10)) as released_on,
        safe.parse_date('%Y-%m-%d', rowupdate) as row_updated_on,

        disc_year as discovery_year,
        discoverymethod as discovery_method,
        disc_facility as discovery_facility,
        pl_controv_flag = 1 as is_controversial,

        pl_orbper as orbital_period_days,
        pl_orbsmax as semi_major_axis_au,
        pl_orbeccen as orbital_eccentricity,
        pl_rade as radius_earth,
        pl_bmasse as mass_earth,
        pl_insol as insolation_earth_flux,
        pl_eqt as equilibrium_temperature_k,

        sy_snum as system_star_count,
        sy_pnum as system_planet_count,
        sy_dist as distance_pc,

        -- Which stellar solution this planet solution used. Joins to stellar_hosts.reference_id.
        regexp_extract(st_refname, r'refstr=(\S+)') as star_reference_id,
        st_teff as star_effective_temperature_k,
        st_rad as star_radius_solar,
        st_mass as star_mass_solar,

        ra as ra_deg,
        dec as dec_deg,

        latest_snapshot.snapshot_loaded_at

    from deduplicated
    cross join latest_snapshot
)

select * from renamed
