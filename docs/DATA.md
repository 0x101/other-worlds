# Data provenance and evidence rules

## Source and snapshot

- **Publisher:** NASA Exoplanet Archive, operated by Caltech under contract with NASA.
- **Table:** Planetary Systems Composite Parameters, `pscomppars`.
- **Endpoint:** `https://exoplanetarchive.ipac.caltech.edu/TAP/sync`
- **Fetched at:** `2026-11-26T05:39:40.440Z`.
- **Result:** 6,473 rows; 6,473 unique planet identifiers; 4,865 unique host names.
- **Exact SQL:** `data-query.sql` and `public/data/provenance.json`.
- **Raw response:** `public/data/pscomppars.json`, stored as the returned JSON array without synthetic rows.
- **Documentation:** https://exoplanetarchive.ipac.caltech.edu/docs/TAP/usingTAP.html and https://exoplanetarchive.ipac.caltech.edu/docs/API_PS_columns.html

The full request succeeded; no bounded fallback subset was needed. No API key was used. The 4.8 MiB raw snapshot is committed once and used directly by the app, avoiding a second derived catalogue copy.

### Traceability companion

A second, non-destructive `pscomppars` request adds uncertainties (`*err1`, `*err2`), limit flags (`*lim`), per-parameter publication links (`*_reflink`), and discovery telescope/instrument/locale fields for 13 numeric measurements. The original base response and its provenance are unchanged; `scripts/validate-data.mjs` enforces the base SHA-256 and exact one-to-one identity, host, and source-value agreement.

- **Exact query:** `traceability-query.sql` and `public/data/traceability-provenance.json`.
- **Raw response:** `data/raw/pscomppars-traceability.json` (not shipped in `dist/`).
- **Runtime response:** `public/data/pscomppars-traceability.json`, schema `other-worlds/pscomppars-traceability-v1`.
- **Counts:** 6,473 rows, 6,473 unique planets, 4,865 systems, 2,321 shared publication-reference strings.
- **Normalization:** rows are arrays in the provenance `fields` order. Reference fields contain zero-based indexes into the shared `references` array. Null stays null. The validator compares every normalized cell with the raw response.
- **Publication links:** the archive's anchor-formatted `reflink` values are parsed into text and an HTTPS URL. They are never inserted as HTML. Fields without a companion reference remain explicitly without a per-parameter reference rather than borrowing another field's citation.

Limit flags are shown as archive-reported upper/lower-limit metadata. Uncertainties retain separate positive and negative values. Missing errors, limits, or references are not inferred. Raw JSON and CSV exports merge the preserved base row with its companion fields and include both exact queries and fetch timestamps; no derived or artistic values are presented as raw source measurements.

### Composite-table caveat

`pscomppars` supplies one row per planet with comparatively complete values that may come from different references. A row is **not necessarily a self-consistent or homogeneous published solution**. The inspector repeats this caveat. `pl_bmasse` is the archive best-mass field and may represent mass, an inclination-corrected mass, or `M sin(i)` according to `pl_bmassprov`; it is not silently described as a direct mass measurement in every case.

## Discovery geography field note

The Atlas disclosure **Discovery has a geography** uses only the preserved base `pscomppars` rows; no new catalogue response or visual asset is fetched. `src/data/discovery-footprints.json` pins the base snapshot path, SHA-256, retrieval instant, exact field mapping, composite-table caveat, projection, facility counts, and scientific limits.

- **Identity and counts:** every one of the 6,473 exact `pl_name` rows appears once at its planetary system's retained `ra` / `dec`. These are planet rows, not unique stars; siblings can overlap. Exact `disc_facility` matching isolates Kepler (2,787), K2 (550), and Transiting Exoplanet Survey Satellite (TESS) (1,027), leaving 2,109 rows from other facilities. Classification never infers mission identity from planet-name prefixes or substitutes `disc_telescope`.
- **Projection:** `src/lib/discoveryFootprints.ts` directly Hammer-projects archive decimal-degree RA/Dec into a 1200 × 600 frame with RA 0° centred, RA increasing left, and north up. The transform is DERIVED; positions and facility labels remain archive-reported. All coordinates are finite and conserved, with independent offline and browser reference calculations.
- **Explicit unknowns:** the retained field documentation does not establish a coordinate epoch/frame for this snapshot, so both are labelled UNSPECIFIED. No propagation, precession, or epoch/frame transform is applied. Coordinate uncertainty columns were not retained and remain NOT_RETAINED rather than being invented. The separate J2000 Kepler field-centre annotation is not mixed into this map.
- **Scientific scope:** the figure explains that discovery patterns reflect observing programmes. It is not a sensitivity, completeness, detector-boundary, distance, live-status, or current-census map. Kepler/K2 and TESS mission copy is bounded historical/primary-mission context, not present coverage.
- **Interaction scope:** the thousands of SVG points mount only while the disclosure is open. Native keyboard-accessible filter buttons affect only the figure; Atlas search, scene selection, camera, canvas/static scene, and exact-link state remain unchanged. Escape and the close button remove the points and restore trigger focus in desktop, mobile, reduced-motion, and no-WebGL modes; the backdrop does the same where exposed outside the phone's full-screen panel.

## Golden-path data

### Earth composite

`public/textures/earth-blue-marble.jpg` is the NASA Blue Marble Earth composite packaged with the pinned Three.js `r180` examples. It was retrieved from `https://raw.githubusercontent.com/mrdoob/three.js/r180/examples/textures/planets/earth_atmos_2048.jpg` and is served locally. It is composite imagery, not a live cloud view or an observed current surface. The exoplanet portraits remain procedural and are not represented as observed surfaces.

### TRAPPIST-1 e beside Earth

The collapsed-by-default **Compare with Earth** control exists only for exact `pl_name = "TRAPPIST-1 e"` in the existing Wonder field guide. It uses the same preserved `pscomppars` row and no new source or request. Opening replaces the ordinary three facts inline rather than adding a route or changing the scene, camera, story, scientific selection, URL, or history.

- **Orbital rhythm — DERIVED:** `365.25 / pl_orbper`. The retained period is `6.101013 days`, producing `59.86710731480166` orbits per 365.25-day Earth-year reference, displayed as `≈ 59.9 orbits in one Earth year`. The reference length is a comparison convention, not a new observation.
- **Radius — MEASURED / archive-reported:** `pl_rade = 0.92 R⊕` beside Earth’s `1 R⊕` unit anchor, sourced as `NASA pscomppars.pl_rade`.
- **Gravity at archive radius — DERIVED:** `9.80665 × pl_bmasse / pl_rade²` m/s², with `pl_bmasse = 0.692 M⊕`. The Earth-gravity ratio is `0.8175803402646502`, displayed as `0.82 g` beside `1 g`. Missing, non-finite, or nonpositive mass/radius fails closed to `Unknown`.
- **Received starlight — MEASURED / archive-reported:** `pl_insol = 0.646` in Earth-flux units, displayed as `0.65 × Earth` beside `1 × Earth`, sourced as `NASA pscomppars.pl_insol`.

The displayed values are rounded for orientation. The existing Observatory retains full source precision, uncertainties, publications, composite-table limitations, and raw evidence. Atmosphere, surface conditions, oceans, and life remain unknown from these fields; similar radius and received starlight are not evidence of habitability, and the procedural portrait remains IMAGINED. `scripts/validate-data.mjs` pins all four source inputs and independently checks the derived arithmetic and display rounding.

### Archived ISS expedition

`data/raw/iss-omm.json` preserves one CelesTrak general-perturbations response for ISS (ZARYA), international designator `1998-067A`, NORAD catalogue ID `25544`. The exact request is `https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=json-pretty`; the response is SGP4 mean-element data in Orbit Mean-Elements Message JSON semantics. CelesTrak's GP documentation supplies the omitted common OMM defaults: Earth centre, TEME frame, UTC time system, and SGP4 theory. Documentation: https://celestrak.org/NORAD/documentation/gp-data-formats.php and https://celestrak.org/NORAD/documentation/gp-data-requests.php.

- **Preservation and identity:** raw SHA-256 `c624f089e59c598a1355cf34f3f6e5030262ee7f6c9d770186dfea6788bf46be`; local preservation recorded at `2026-11-27T19:21:43.000Z`, explicitly not an upstream HTTP-header timestamp. Exact source epoch is `2026-11-27T09:29:25.185696Z`; the millisecond selection is `2026-11-27T09:29:25.185Z`. The source was **9 h 52 min old when preserved**, a historical age rather than a current staleness or accuracy claim.
- **Propagation:** exactly pinned satellite.js 7.2.0 (MIT) supplies `json2satrec` and `propagate`; no orbital algorithm is reimplemented. Its 7.2.0 change log specifically fixes OMM microsecond-epoch retention. The preserved source reference is Earth-centred TEME `[-5736.73520774008, -3641.675924088093, -0.00677716437]` km, geocentric distance `6794.993331847605 km`, with no light-time correction or numeric uncertainty estimate.
- **Time contract:** manual previous/next steps are 10 minutes inside `2026-11-26T21:29:25.185Z` through `2026-11-27T21:29:25.185Z`, with source-epoch reset. The ±12 h interaction bound is not an accuracy guarantee. Invalid or out-of-window exact links fail closed to the source epoch; leaving Earth removes ISS URL state. No playback, visitor-clock fallback, or runtime CelesTrak request exists.
- **Trace and display:** 47 local SGP4 samples at two-minute spacing cover 92 minutes near the selection and are clamped at the interaction boundaries. Display preserves TEME direction using `(x,z,−y)` but fixes trace radius at `2.65` scene units around Earth radius `2`; radial separation is exaggerated. The phone layout applies one uniform display-only scale to Earth, atmosphere, trace, and marker, preserving their ratio without changing the camera or source vectors. Earth's composite texture is not time-registered. No ground track, visibility, pointing, or observed-surface claim is made.
- **Offline rebuild:** `npm run data:iss` validates the preserved raw OMM and deterministically rebuilds `src/data/iss-expedition.json`. It does **not** fetch or refresh CelesTrak. `npm run data:validate` independently verifies raw/manifest equality, hash, source semantics, reference propagation, bounds, and changed-time geometry.

### Timestamped Moon expedition

`src/data/moon-expedition.json` is schema `other-worlds/moon-expedition-v1`, deterministically generated offline by `npm run data:moon` with exactly pinned Astronomy Engine 2.1.19. It preserves a geometric geocentric Moon-centre reference at `2026-12-18T00:00:00.000Z`; generation was recorded locally at `2026-11-27T22:29:52.000Z`, with no remote catalogue retrieval or visitor-clock fallback.

- **Source and frame:** `GeoMoon(date)` supplies EQJ/J2000 au relative to Earth's centre. The reference retains both EQJ `[0.002563606215, 0.000130955352, 0.000227476596]` au and the separate ECL/J2000 display vector. Geocentric distance is `385514.9531405406 km`, derived with the library's `KM_PER_AU`; the rounded kilometre readout does not imply an uncertainty estimate. The pinned documentation identifies the Improved Lunar Ephemeris of 1954 / Brown lunar-theory lineage. Input is UTC milliseconds; the library approximates UT1 and UTC as equivalent and derives TT internally.
- **Time contract:** previous/next steps are three hours inside `2026-12-17T00:00:00.000Z` through `2026-12-19T00:00:00.000Z`, with reference-epoch reset and exact `?moon=` links only on Earth. The ±24 h interaction bound is not an accuracy guarantee. Invalid/out-of-window links fail closed to the reference epoch. Only one of the ISS and Moon instruments can be active; legacy `?iss=` takes precedence if a malformed link contains both.
- **Trace and display:** 25 local `GeoMoon` samples at one-hour spacing cover 24 hours near the selection and are clamped at the interaction boundaries. `RotateVector(Rotation_EQJ_ECL())` supplies the display vector; `(x,z,−y)` preserves its direction while separation is fixed at `3.45` scene units around Earth radius `2`, followed by common screen-fit scaling. Source vectors and physical distance remain unchanged.
- **Scientific limits:** the Moon is an enlarged schematic marker, not an observed surface portrait or calculated phase. No light-time correction, aberration correction, independent numeric uncertainty, visibility, ground track, pointing, or time-registered Earth texture is claimed. The Moon expedition is separate from the eight-planet Solar model and does not add a general major-moon catalogue.

### Solar System reference snapshot and selected epochs

`src/data/solar-system.json` is schema `other-worlds/solar-system-snapshot-v1`, generated by `npm run data:solar` with Astronomy Engine 2.1.19. It preserves the eight planet centres at reference epoch `2026-11-26T00:00:00.000Z`; the default view does not read the visitor's clock and is not live telemetry.

- `HelioVector` supplies geometric heliocentric planet-centre positions in au, EQJ/J2000 mean-equator coordinates. `src/lib/goldenPath.ts` applies the same pinned runtime method at a selected epoch.
- The explicit product window is `2000-01-01T00:00:00.000Z` through `2100-01-01T00:00:00.000Z`. URL input fails closed to the reference epoch; date controls choose midnight UTC. This is a declared interaction bound, not a separate accuracy guarantee.
- Input is an explicit UTC instant. Astronomy Engine documents that it approximates UT1 and UTC as equivalent and derives TT internally; this slice exposes no independent ephemeris uncertainty estimate.
- Original EQJ vectors, heliocentric distances, generator version, generation time, and method are retained for the reference snapshot. Selected epochs retain both computed vectors in the pure data path and still-fallback attributes.
- `RotateVector(Rotation_EQJ_ECL())` supplies ECL/J2000 display coordinates. The visible frame label names this display transformation; source EQJ and display ECL semantics are not conflated.
- Previous/next-day controls and date selection pause playback. Optional playback advances by elapsed render time at 0.25, 1, 7, 30, or 365 model days per second, never the visitor clock. Reduced motion removes playback and retains manual stepping.
- This eight-planet Solar System model includes no satellites or major moons and applies no light-time or aberration correction. The separate Earth-anchored ISS expedition above does not add satellites to this Solar model.
- Display radius is `3.8 + ln(1 + au) × 6.2` scene units. Body glyphs are enlarged and rings are guides, not complete orbital paths. Epoch changes update existing meshes/rings without recreating the renderer or moving the camera.

### Gaia DR3 neighbourhood, NASA host overlay, and look-back

The neighbourhood's stellar layer is a bounded, quality-filtered Gaia DR3 snapshot, not a random starfield or a complete census.

- **Publisher and access:** ESA Gaia data processed by DPAC, retrieved through the ARI Gaia Archive partner TAP endpoint `https://gaia.ari.uni-heidelberg.de/tap/sync` at `2026-11-27T00:33:19.000Z`.
- **Preserved evidence:** `data/raw/gaia-dr3-neighbourhood.csv` is the raw CSV response, SHA-256 `b61bb8e0d0f5ab33117e29959471fee7bb608981efc410da3e42de96b8b257dc`. `gaia-dr3-neighbourhood-query.sql` and the runtime manifest retain the exact ADQL. `src/data/gaia-neighbourhood.json` records endpoint, retrieval time, source tables, units, epoch, frame, origin, motion policy, transformations, and all 384 rows.
- **Selection:** the largest-parallax 384 rows inside a 50 mas / 20 pc gate, with parallax S/N ≥ 20, RUWE ≤ 1.4, at least 10 visibility periods, five-parameter solution 31, G ≤ 12, non-null BP−RP and proper motions, and valid ordered distance intervals. Ordering is descending parallax with exact source ID as the tie-breaker. Brightness, quality, and row-limit selections preclude a completeness claim.
- **Identity and measured astrometry:** Gaia source IDs remain exact decimal strings. DR3 retains the EDR3 astrometry and source list. Directions and proper motions are ICRS-aligned at J2016.0 / TCB. `pmra` is μα* = μα cos δ, the local east/tangent component in mas/year, and receives no second cosine factor; `pmdec` is μδ. Both proper-motion errors remain attached. The direct field reference is https://gea.esac.esa.int/archive/documentation/GDR3/Gaia_archive/chap_datamodel/sec_dm_main_source_catalogue/ssec_dm_gaia_source.html. No parallax zero-point correction is applied.
- **Derived selected time:** for integer TCB Julian-year offset Δt in −10,000 through +10,000, the model computes `r = r_med_geo × u + Δt × r_med_geo × (pmra × e_ra + pmdec × e_dec) × π / (180 × 3600 × 1000)`, where `u` is the reference unit direction and `e_ra`/`e_dec` are local east/north unit vectors. This is constant Cartesian transverse velocity, not an orbit or a full six-dimensional astrometric solution. Radial velocity is zero only as an explicit model assumption—not a measurement. No perspective/binary/orbital acceleration or visitor-clock behavior is added.
- **Uncertainty boundary:** the model computes a selected-time direction and model vector length, but does not propagate full astrometric covariance, distance uncertainty, or unknown radial-velocity uncertainty. No selected-time credible region or distance interval is invented. Previous/next controls step 1,000 years; the slider supports every integer offset; reset returns to J2016.0. Exact `?gaiaTime=` input rejects malformed, fractional, explicitly `+`-signed, leading-zero, and out-of-range values by failing closed to zero.
- **Distance:** `gaiaedr3_complements.distances` supplies Bailer–Jones et al. (2021) geometric posterior medians (`r_med_geo`) and 16th/84th-percentile bounds (`r_lo_geo`, `r_hi_geo`) in parsecs. The inspector labels these as J2016.0 values and displays the published median and interval, never a naive `1000 / parallax` replacement or a selected-time interval. The reference is https://doi.org/10.3847/1538-3881/abd806.
- **Display transform:** reference direction is `(cos(dec)cos(ra), sin(dec), cos(dec)sin(ra))`. For the Sun observer, selected-time direction comes from normalizing the derived Cartesian vector while display radius remains fixed at `5 + log10(r_med_geo + 1) × 13` scene units. For the Barnard observer, the same logarithmic transform uses derived observer-relative model distance instead; no observer-relative distance interval is created. BP−RP alone drives the disclosed display colour ramp; G is retained for selection and inspection. These are visual encodings, not resolved stellar images or physical scene distances.
- **Spatial display selection:** a display-space octree indexes only the already-derived render positions. Guarded-sphere frustum culling omits offscreen points, while projected leaf diameter selects full or reduced sprite treatment. Both tiers retain exact source identity and colour; culling and LOD never alter astrometry, physical/model distances, published intervals, the full DOM selector, or catalogue eligibility. No synthetic centroid, combined magnitude, binary page, or additional catalogue row is introduced.
- **Licensed survey context:** `public/images/gaia-edr3-source-density.jpg` is the exact 1500 × 750 ESA/Gaia/DPAC EDR3 source-density Hammer map, CC BY-SA 3.0 IGO, retrieved at `2026-12-03T07:26:32.000Z` with SHA-256 `bb68b93812afd4493b4eac8cf4f328813db74583636d2580b347dc56454cbba9`. ESA explicitly says the figure is equally applicable to DR3; brightness encodes source density rather than stellar luminosity, and dust/scanning artefacts remain disclosed. The unmodified base image loads only when the method sheet opens. A separate SVG rotates each retained source's original J2016.0 ICRS direction into the Galactic frame and Hammer-projects one gold point per exact source ID. These 384 points remain fixed under selected-time/Barnard-observer controls and carry no distance, brightness, uncertainty, aggregate, or synthetic encoding. The query has no RA/Dec region predicate, but its other selections and row limit make the overlay non-uniform and incomplete, never an all-sky census or current-camera footprint. `src/data/gaia-survey-context.json` preserves the source, explanation, license, retrieval, orientation, hash, and selection policies.
- **Imagined exterior Milky Way:** `public/images/milky-way-gaia-2025-labelled.jpg` is the exact unmodified 1000 × 1000 January 2025 ESA/Gaia/DPAC, Stefan Payne-Wardenaar labelled face-on artist’s impression, CC BY-SA 3.0 IGO, retrieved at `2026-12-06T07:30:24Z`, 263,800 bytes, SHA-256 `0f61d00711f9989e717a66a85d5deff3f7106849300ebaf2c79e5e615245e344`. The source’s Solar System annotation is retained without an application-invented pixel overlay. This is IMAGINED artwork informed by Gaia results, not an observed exterior photograph, current-camera or selected-time rendering, complete structure solution, or procedural starfield. ESA states that no spacecraft can photograph the whole galaxy from outside and distant regions remain educated guesses based on incomplete data. The figure mounts only with the existing neighbourhood method and adds no route, renderer, camera state, or remote asset request. `src/data/milky-way-context.json` and `src/lib/milkyWay.ts` pin these semantics; `npm run data:validate` independently checks the exact local bytes/hash.
- **Derived observer shift:** exact `?gaiaObserver=barnard` state selects retained Gaia DR3 source `4472832130942575872` as the geometric origin. At the same integer TCB year offset, Barnard’s derived Cartesian vector is subtracted from every other retained source vector. Observer-relative direction and model distance are DERIVED from that subtraction; published Bailer–Jones medians and intervals remain J2016.0 heliocentric values. The observer has no direction from itself and is omitted, leaving 383 sources plus a separate Sun/home marker at the exact negative observer vector. This is geometric only: no light-time, aberration, visibility, observer-surface, or spacecraft-view correction is applied. Any other observer token fails closed to `sun`, and other views omit the parameter.
- **Illustrative reference thread:** six distinct retained non-observer source IDs form an application-only guide in both observer states. Its vertices use the same measured/derived geometry, so the same thread visibly deforms after the observer shift. Only the connecting lines are IMAGINED: they are not an IAU constellation, an official stick figure, or a physical association. The IAU reference is https://www.iau.org/IAU/IAU/Astronomy-FAQs/Constellations.aspx.

An independent overlay selects the 96 nearest unique NASA exoplanet hosts having complete RA/Dec and a positive finite `sy_dist`. Direction and parsec distance come from the preserved NASA snapshot; display radius is `5 + log10(distancePc + 1) × 13`. Rows with missing or invalid geometry are excluded, never assigned a default distance. The larger host lights are not represented as a Gaia crossmatch, retain system-picking priority, and do not move when Gaia selected time changes. They are hidden for the Barnard observer rather than incorrectly propagated, then restored at unchanged Sun-centred archive geometry on return. Every visible Gaia point also has an exact-ID DOM selector and an inspector for derived selected-time or Barnard-centred RA/Dec, J2016.0 heliocentric distance/interval, optional observer-relative model distance, proper motions/errors, parallax/error, photometry, RUWE, visibility, epoch, time scale, and frame.

Look-back places the observer along the selected host's archive direction, facing the Sun at the local origin. The archive distance remains available in parsecs, but the display distance is compressed. Earth is unresolved and the scene is a schematic direction home, not an observed view. Missing geometry disables the action with an explanation.

## Field mapping

| Product concept | NASA source fields | Treatment |
|---|---|---|
| Planet and host identity | `pl_name`, `hostname` | Required non-empty strings; duplicate planet names rejected |
| System composition | `sy_pnum`, `sy_snum`, `cb_flag` | Source values; sibling list grouped by `hostname` |
| Radius, mass, density | `pl_rade`, `pl_bmasse`, `pl_bmassprov`, `pl_dens` | Earth units / g cm⁻³; mass provenance shown |
| Orbit | `pl_orbper`, `pl_orbsmax`, `pl_orbeccen` | Days, au, dimensionless |
| Energy environment | `pl_eqt`, `pl_insol` | Kelvin and Earth flux; equilibrium temperature is a modeled source value |
| Host | `st_teff`, `st_rad`, `st_mass`, `st_spectype`, `st_lum` | Kelvin, solar units, spectral label, log solar luminosity |
| Discovery | `disc_year`, `discoverymethod`, `disc_facility`, `disc_refname` | Source metadata; reference retained in raw snapshot |
| Sky and distance | `ra`, `dec`, `sy_dist` | Decimal degrees and parsecs |
| Status and detections | `pl_controv_flag`, `tran_flag`, `rv_flag`, `ttv_flag`, `pul_flag`, `ptv_flag`, `ast_flag`, `obm_flag`, `micro_flag`, `etv_flag`, `ima_flag`, `dkin_flag` | Positive flags shown as labels; controversial/circumbinary status exposed |

### System architecture and orbital fallback

`sy_snum` is the archive-reported number of gravitationally bound stars in a planetary system. `cb_flag` reports whether a planet orbits a binary system; `pl_orbper` is the orbit around the host star or system, and `pl_orbsmax` is the elliptic-orbit semi-major axis in au. These row-level fields establish architecture and the planet's orbit, not a companion star's physical solution.

The application classifies an exact `sy_snum=1, cb_flag=0` row as single-star and an exact `sy_snum=2, cb_flag=1` row as circumbinary. Other multi-star rows remain generic multi-star, and missing or contradictory flags remain unknown rather than forcing a binary interpretation. TRAPPIST-1 has seven preserved rows with `sy_snum=1, cb_flag=0`; TRAPPIST-1 e retains `pl_orbsmax=0.02925 au` and `pl_orbper=6.101013 days`. Kepler-16 b retains `sy_snum=2, cb_flag=1`, `pl_orbsmax=0.7048 au`, and `pl_orbper=228.776 days`.

Kepler-16's row-level `st_mass=0.6897`, `st_rad=0.6489`, and `st_teff=4450 K` do not supply a companion radius, mass, temperature, luminosity, physical separation, or binary-orbit solution. The existing host glyph is offset for the circumbinary display; the hollow companion marker, its separation, and orbital phases are explicitly IMAGINED. No second light source or companion physical parameters are invented.

## Missing values

NASA `null` remains JavaScript `null`, renders as `Unknown`, and never becomes zero. Filters requiring a value exclude unknowns. Calculations requiring multiple values return `Unknown` if any input is missing.

Selected missing counts in this snapshot: radius 50; mass 31; density 146; orbital period 358; semi-major axis 499; eccentricity 1,072; equilibrium temperature 542; insolation 598; host effective temperature 311; host spectral type 4,046; system distance 28. The complete per-field record is in `provenance.json`.

## MEASURED / DERIVED / IMAGINED contract

The Observatory’s collapsed-by-default **How do we know?** disclosure gives novices a source-bounded path through this contract. It reports the selected row’s `discoverymethod` (the method of first identification) and existing positive detection labels, without claiming that either supplies every parameter. It explicitly defines MEASURED as archive-reported rather than necessarily directly read by an instrument, identifies equilibrium temperature as a modeled source field, and retains the warning that PSCompPars can combine different references into a set that is not self-consistent. DERIVED describes application calculations such as mass-and-radius surface gravity; IMAGINED describes artistic surfaces, palettes, and scene choices. Missing context remains Unknown. The native disclosure is transient and preserves the expert tabs, source links, exports, exact requests, URL/history, and scene/camera state. Field semantics follow the [NASA Exoplanet Archive PS/PSCompPars column definitions](https://exoplanetarchive.ipac.caltech.edu/docs/API_PS_columns.html).

### MEASURED

The label means **archive-reported source field**, not necessarily a direct instrument reading. Each item names its `pscomppars` column. Original sources may themselves model values, notably equilibrium temperature and composite mass. Other Worlds does not add uncertainty, provenance, or precision that is absent from the snapshot.

### DERIVED

- **ISS position:** satellite.js SGP4 propagation of one preserved CelesTrak OMM at an explicit historical UTC instant, in Earth-centred TEME kilometres. The interface and manifest distinguish this derivation from the source elements and from any live observation; radial display scaling is separately disclosed and does not alter the retained vector.
- **Gaia selected-time direction:** constant Cartesian transverse motion from measured J2016.0 tangent components and the published geometric median distance. Zero radial velocity is a model assumption; source proper-motion errors remain visible, no selected-time covariance is claimed, and the displayed J2016.0 distance interval is not relabeled as a propagated result.
- **Gaia observer-relative geometry:** subtraction of Barnard’s selected-time derived Cartesian vector from every other retained source at the same TCB offset. Observer-relative direction, model distance, display radius, and the Sun’s negative-observer-vector position are derived; published distances remain heliocentric J2016.0 values and no observer-relative interval or light-time/aberration correction is invented.
- **Surface gravity:** `9.80665 × pl_bmasse / pl_rade²` m/s², only when both values are finite and positive. This is not a habitability claim.
- **World class:** app-only thresholds: gas giant if radius ≥ 5.5 R⊕ or mass ≥ 100 M⊕; otherwise ice giant if radius ≥ 3.1 R⊕ or mass ≥ 30 M⊕; otherwise sub-Neptune if radius ≥ 1.8 R⊕; otherwise rocky when radius < 1.8 R⊕ or mass < 30 M⊕; otherwise unknown. These are visualization categories, not official NASA classes.
- **Orbit radius:** measured au is compressed as `clamp(3.8 + ln(1 + au) × 5, 4, 24)` scene units. If au is missing on an explicitly single-star row but period and host mass exist, a Kepler estimate `a = (M × P_years²)^(1/3)` is labeled DERIVED. Circumbinary, generic multi-star, and unknown architectures cannot use this one-mass fallback.
- **Planet display scale:** bounded cube-root radius scaling preserves influence without implying a to-scale body.

### IMAGINED

- The six-source Gaia reference thread is an application-only connecting guide, not an IAU constellation, official stick figure, or physical association. Only its lines are IMAGINED; all six exact source identities and vertex positions remain measured or derived in both observer states.
- Terrain, clouds, bands, palette variation, atmospheric thickness/color, and axial tilt are deterministic artistic reconstruction from the FNV-1a hash of `pl_name` and a seeded PRNG.
- Orbital phase and system orientation are illustrative, not positions for a date. If no orbital scale can be calculated, index-spaced radii are labeled IMAGINED. The exact two-star circumbinary display uses a hollow companion marker and schematic connector; companion geometry, separation, and phases are IMAGINED, while the planet's measured semi-major axis remains measured. Responsive system framing changes only camera distance/projection into the usable safe frame: display scale remains `1`, display offset remains `0`, and archive fields and local schematic vectors are unchanged.
- Atlas distance is logarithmically compressed. For the 28 rows lacking distance, an atlas-only radial shell is used and `skyPosition` marks it IMAGINED; no parsec value is fabricated. The same rule applies to missing direction fields, although this snapshot has complete RA/Dec.
- Filters named `Rocky` and `Gas & ice giants` use the DERIVED class thresholds; `180–320 K` is an explicit archive-temperature filter, not a habitability label.
