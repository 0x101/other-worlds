# Other Worlds

A locally runnable, continuous cosmic journey built with React, TypeScript, Vite, and Three.js. It opens at **Earth**, offers a bounded archived **ISS expedition**, travels through a selected-epoch **Solar System** and a quality-filtered **Gaia DR3 neighbourhood** with real exoplanet-host lights, arrives at **TRAPPIST-1 e**, and looks back toward home. The complete exoplanet atlas remains available as **Explore**, using the same renderer and URL state.

The included NASA Exoplanet Archive snapshot contains **6,473 unique planets in 4,865 systems**. It is preserved data, not a live or complete current census. A separate Gaia snapshot contains **384 unique nearby sources** with published geometric-distance intervals. The optional Earth expedition preserves one CelesTrak ISS orbital-element response and derives historical positions locally; it never presents a live tracker.

## Run

Requires Node.js 22.12+ (developed and verified with Node.js 24.22.1).

```bash
npm ci
npm run dev -- --host 127.0.0.1 --port 7100
```

Open `http://localhost:7100/`. The Vite `dev` script forwards host and port arguments. No API key, backend, account, runtime data service, or external asset request is required.

## Verify

```bash
npm test
npm run build
npm run data:validate                    # NASA + Gaia + ISS raw/runtime integrity audit
npm run validate:browser                 # development server, then stops it
node scripts/validate-browser.mjs --preview  # production dist, then stops it
```

Browser validation requires Playwright Chromium (`npx playwright install chromium` on a fresh machine). It writes final screenshots and `evidence/browser-report.json`. The validation script owns and stops its server and descendants; it does not leave a preview running. Rebuild before using `--preview` after source changes.

## Data and golden path

The application reads the bundled real snapshot at `public/data/pscomppars.json`; it does not depend on a live NASA request at runtime. `public/data/provenance.json` records the exact request URL, query, fetch time, counts, field list, missing counts, attribution, and composite-table caveat. `data-query.sql` contains the same query.

A separate 3.5 MiB columnar companion adds source uncertainties, limit flags, per-parameter publications, and discovery instrument metadata. Its 17 MiB raw response remains reproducible at `data/raw/pscomppars-traceability.json` and is not shipped. Both files are cross-checked for all 6,473 planets before the atlas opens. Raw JSON/CSV export is available in the evidence inspector.

The golden route is:

```text
Earth → Solar System → Gaia neighbourhood + nearby hosts → TRAPPIST-1 system → TRAPPIST-1 e → look back home
```

- Earth uses a locally bundled, Three.js-packaged NASA Blue Marble composite, explicitly not a live cloud view.
- The optional **Meet the ISS** expedition preserves one CelesTrak OMM response for NORAD `25544`, with exact source epoch `2026-11-27T09:29:25.185696Z`, raw hash, local preservation time, and historical source age. Satellite.js 7.2.0 derives Earth-centred TEME positions locally inside a ±12 h interaction window. Manual 10-minute steps and a 47-point trace use no playback or runtime source request; the marker's direction is retained while radial separation is exaggerated and disclosed.
- The optional **Meet the Moon** expedition uses Astronomy Engine 2.1.19 `GeoMoon` at preserved reference epoch `2026-12-18T00:00:00.000Z`, with geocentric EQJ/J2000 au and separate ECL/J2000 display vectors. Explicit three-hour steps stay inside ±24 h, a 25-point trace remains derived rather than observed, and exact `?moon=` links work only on Earth. Separation is compressed and the enlarged schematic marker is not an observed surface or calculated phase. `npm run data:moon` deterministically rebuilds the local manifest offline.
- `src/data/solar-system.json` preserves eight Astronomy Engine 2.1.19 heliocentric positions for reference epoch `2026-11-26T00:00:00.000Z`, with source EQJ/J2000 and display ECL/J2000 vectors in au. The same pinned runtime computes selected epochs in the declared 2000–2100 UTC window. `npm run data:solar` deliberately regenerates only the reference snapshot. Distances and body sizes are visually compressed and disclosed; no live, light-time-corrected, or aberration-corrected claim is made.
- `src/data/gaia-neighbourhood.json` holds 384 quality-filtered Gaia DR3 sources at J2016.0 / TCB, retrieved through the ARI Gaia Archive partner on `2026-11-27T00:33:19.000Z`. Exact string source IDs, parallax/error, proper motions/errors, photometry, quality fields, and Bailer–Jones geometric posterior distances with 16th–84th-percentile intervals are retained. Manual selected-time controls derive directions from constant Cartesian transverse motion over −10,000 through +10,000 integer Julian years. Gaia `pmra` is already μα* = μα cos δ; radial velocity is zero only by disclosed assumption. The published distance interval stays at J2016.0, and the Sun-observer display radius remains fixed at its median. The raw CSV, SHA-256, exact ADQL, endpoint, units, motion/observer policies, and transformations are preserved; distances are not `1000 / parallax`.
- The neighbourhood method includes a locally bundled ESA/Gaia/DPAC full-sky source-density map under CC BY-SA 3.0 IGO. ESA explicitly describes the EDR3 figure as equally applicable to DR3. A separate Hammer-projected SVG overlays exactly the 384 retained source IDs at their fixed J2016.0 Galactic directions; it never follows selected-time or observer controls. The figure is derived survey context, not a live sky, current camera field, stellar-brightness map, or completeness claim. Source URLs, retrieval time, image dimensions, and SHA-256 are retained in `src/data/gaia-survey-context.json`.
- The same method includes the exact January 2025 ESA/Gaia/DPAC, Stefan Payne-Wardenaar face-on Milky Way artist’s impression under CC BY-SA 3.0 IGO. The unmodified 1000 × 1000 local JPEG retains the source Solar System annotation and loads only with the method. It is explicitly IMAGINED Gaia-informed artwork, not an exterior photograph, current-camera or selected-time rendering, observed surface, or complete structural solution; ESA’s distant-region uncertainty remains attached. A keyboard-accessible full-size link, source/license links, retrieval time, and SHA-256 are provided without adding a galaxy route, renderer, or remote runtime dependency.
- The Atlas field note **Discovery has a geography** projects all 6,473 preserved NASA planet rows into a Hammer map only while open. Native buttons isolate exact `disc_facility` values for Kepler (2,787 rows), K2 (550), and TESS (1,027), then restore every row. Positions remain archive-reported RA/Dec with explicitly unspecified epoch/frame; the projection is derived and carries no distance, sensitivity, completeness, detector-boundary, or current-census claim. Filtering never changes Atlas search, selection, camera, or exact-link state.
- **Observe from Barnard’s Star** selects exact source `4472832130942575872` as a derived geometric origin with `?gaiaObserver=barnard`. At the same selected TCB time, its Cartesian vector is subtracted from the other 383 retained sources; the Sun appears at the exact negative observer vector. Observer-relative direction, model distance, and logarithmic display radius are derived without a new distance interval, light-time correction, aberration correction, visibility claim, or observer surface. A six-source application-only thread makes the perspective shift visible and is explicitly not an official constellation or physical association.
- The authored story **You Are Here** connects five explicit moments on the persistent scene: Earth → selected-epoch Solar System → Sun-observer Gaia neighbourhood → TRAPPIST-1 e’s seven-world system → schematic look-back home. Solar UTC and Gaia selected-time/frame controls remain available in their applicable moments; exact links canonicalize the story’s place, destination, and observer rather than opening a detached viewer.
- The authored story **The Moving Sky** connects three explicit Sun-observer moments on the same neighbourhood: J2016.0 − 10,000 Julian years → J2016.0 → J2016.0 + 10,000 Julian years. Each moment owns its canonical selected time; moment navigation preserves the scene, camera, independent NASA overlay, and Galactic-frame state. Measured J2016.0 astrometry remains distinct from derived selected-time directions and the fixed reference-distance display. No autoplay, observed past/future sky, invented radial velocity, or selected-time distance interval is claimed.
- The authored story **A World Around Another Star** is a three-moment close encounter: TRAPPIST-1’s real seven-world system → TRAPPIST-1 e’s evidence-bound portrait → schematic look-back home. Archive fields, derived explanations, deterministic imagined artwork, and unresolved Earth remain explicitly distinct; the portrait moment retains its exact camera in the reopen link.
- The authored story **The End of Constellations** turns that existing neighbourhood into three moments: Sun observer → Barnard observer → Sun observer. Its source identities and selected-time directions remain measured or derived; only the connecting thread is imagined. The story is an authored perspective on the same bounded scene, not a new catalogue, observed sky from Barnard’s Star, or claim that IAU constellation boundaries are physical objects.
- The neighbourhood overlays the 96 nearest NASA exoplanet-host systems with complete positive archive distances and directions as larger selectable lights for the Sun observer. This independent overlay is not a Gaia crossmatch, and neither layer is a complete stellar census. It is hidden for the Barnard observer and restored at unchanged archive geometry on return. Missing geometry is excluded, not invented.
- System arrivals use `sy_snum` and `cb_flag` to distinguish explicit single-star rows, exact two-star circumbinary systems, generic multi-star systems, and unknown architecture. TRAPPIST-1 retains seven single-star rows; Kepler-16 b retains its archive `0.7048 au` planetary orbit around the binary. Kepler-16's hollow companion marker, separation, size, and phases are imagined, not a reconstructed binary solution. PH1 b remains a generic four-star system with no unbuilt companion marker. The one-mass orbital-radius fallback is restricted to explicit single-star rows.
- Look-back uses the selected host's archive direction and distance to face the Sun and unresolved Earth. It is a schematic, not an observed view.

To intentionally refresh the NASA snapshots:

```bash
npm run data:fetch                 # replaces the preserved base: review deliberately
npm run data:fetch:traceability   # raw + normalized companion
npm run data:validate
npm test
npm run build
```

A NASA refresh replaces the snapshot with a new full real response and refuses suspiciously small or duplicate-containing responses. Review and commit the resulting data and provenance together.

To intentionally refresh the bounded Gaia slice, run `npm run data:gaia`. It makes one 120-second-bounded ARI TAP request and validates the complete response before replacing the raw CSV, runtime manifest, and `gaia-dr3-neighbourhood-query.sql`. To rebuild deterministically from the preserved raw response instead, use `npm run data:gaia -- --input data/raw/gaia-dr3-neighbourhood.csv --retrieved-at 2026-11-27T00:33:19.000Z`. Review and commit all three outputs together.

`npm run data:iss` is an **offline rebuild**, not a refresh: it validates `data/raw/iss-omm.json` and regenerates only `src/data/iss-expedition.json` from that preserved response. It never contacts CelesTrak.

## Controls and sharing

- On Earth, Meet the ISS opens the archived source epoch; step backward/forward by 10 minutes, reset to the source epoch, inspect orbit/staleness/scale, or close the expedition. Its exact selected instant is shareable with `?iss=…` only on Earth, and leaving Earth clears it.
- Leave Earth, enter the Solar System, travel to nearby suns, plot the TRAPPIST-1 course, approach the world, then look back, resume the portrait, or return home.
- In the Solar System, choose a UTC date, step one day, or play/pause model time at 0.25, 1, 7, 30, or 365 days per second. The render clock advances from elapsed frame time rather than fixed per-frame increments; pause commits the exact displayed millisecond epoch to the URL, while leaving Solar System commits the current epoch without per-frame history writes. Epoch changes preserve the existing canvas and camera. Reduced motion removes playback and keeps explicit stepping.
- In the neighbourhood, step ±1,000 Julian years, choose any integer offset from −10,000 through +10,000 with the slider, reset to J2016.0, or reversibly observe from Barnard’s Star. Exact `?gaiaTime=…` and `?gaiaObserver=barnard` links restore the derived sky without resetting the canvas or camera. The Sun observer retains independent NASA hosts; the Barnard observer hides them, omits only its self-direction, and keeps the Sun as home. Select a Gaia point or exact source ID to inspect selected-time or Barnard-centred RA/Dec alongside measured proper-motion errors, the published J2016.0 heliocentric distance interval, and optional derived observer-relative model distance. NASA host lights retain planet-system picking priority while visible.
- On Earth, **Begin You Are Here** opens the five-moment authored route. Direct moment tabs and Previous/next controls move through Earth, Solar System, neighbourhood, TRAPPIST-1 system, and look-back without replacing the canvas. The Solar and Gaia instruments retain explicit selected-time changes; ordinary sibling, place, or observer navigation leaves the story rather than contradicting its canonical state.
- In **Stories**, begin any of four authored journeys. **The Moving Sky** uses three moment tabs or Previous/next actions to move through −10,000 years, J2016.0, and +10,000 years from the Sun without replacing the canvas or camera. Its active moment canonicalizes contradictory URL time/observer input; manually changing Gaia time exits into ordinary exploration with a reversible history step. **The End of Constellations** moves through the Sun, Barnard’s Star, and home perspectives. **A World Around Another Star** moves from the TRAPPIST-1 system into TRAPPIST-1 e’s portrait and then schematic look-back; Wonder evidence and Observatory access remain available, while entering a different interpretation or selecting a sibling exits the story. Selected Gaia time, the Galactic-frame guide, source inspection, and scientific methods remain available where applicable. **Share this moment** opens a focus-contained exact-link dialog with clipboard and manual-copy fallback; **Leave the story** returns to ordinary controls at the current place without losing applicable scientific context, while the final **Return to Earth** resumes the main journey. Manually changing observer or navigating to another view also exits the authored sequence.
- Hover or focus identifies Solar bodies, system planets, NASA hosts, and exact Gaia points with concise, provenance-bound labels. Canvas hover uses cached pointer state and at most one raycast per render frame; a restrained ring and collision-aware tooltip clear on drag, cancellation, leave, and view changes. Solar identity items are keyboard-focusable, system siblings have exact accessible labels, and **Visit a NASA host** provides a DOM selector in both WebGL and static modes. Selecting a host opens its first sorted sibling with complete archive geometry (TRAPPIST-1 b for TRAPPIST-1); the separate golden-path action still selects TRAPPIST-1 e.
- Explore opens the full atlas without abandoning the continuous application. Drag the atlas, Solar System, or planet to orbit; scroll/pinch to travel where enabled. On Earth, drag to orbit and wheel/pinch to zoom. **Fit place** reframes Earth, the complete Solar display orbits, or the selected exoplanet system inside the space actually left by its narrative and controls; resizing preserves an explored camera pose while updating only the projection.
- Search by planet or host; filter by derived rocky/giant class, archive equilibrium-temperature band, transit flag, or distance. Select a result or 3D target, choose a sibling world, then approach the planet.
- In Explore, **Map discovery footprints** opens the source-bounded Hammer field note. Filter All / Kepler / K2 / TESS with pointer or keyboard, inspect the mission-history context, then dismiss with Escape, the close button, or the exposed backdrop without changing the underlying Atlas journey.
- Wonder gives concise, evidence-bound explanations; three curated journeys resolve only real catalogue entries.
- Observatory separates **MEASURED** archive-reported fields, **DERIVED** app calculations, and **IMAGINED** reconstruction, with source uncertainties, publications, raw exports, and dialog focus management.
- URLs preserve the current view, selected ISS, Moon, Solar System, and Gaia times, bounded Gaia observer, authored story/moment, Galactic-frame guide, planet, journey origin, interpretation mode, search/filter, evidence state, camera angles, and selected Share template. Gaia offsets serialize only in the neighbourhood and only when nonzero; malformed values fail closed to J2016.0. Only the exact `barnard` observer token is accepted, only in the neighbourhood; all other values fail closed to the Sun and the default observer is omitted. `story=you-are-here` accepts strict moments `1`–`5` only at their matching Earth, Solar, neighbourhood, system, or look-back views; its system and look-back moments always select TRAPPIST-1 e and its neighbourhood always uses the Sun observer. `story=the-moving-sky` accepts strict moments `1`–`3` only in the neighbourhood and canonicalizes their selected times to `−10000`, `0`, and `+10000`; contradictory URL time and observer values are replaced by the authored moment. `story=end-of-constellations` accepts strict moments `1`–`3` only in the neighbourhood. `story=a-world-around-another-star` accepts strict moments `1`–`3` only at TRAPPIST-1 e’s system, planet, and look-back views respectively; its portrait link retains `az` / `el` camera state without enabling a world Share template. An omitted story step means moment 1, malformed or misplaced story state fails closed, and each active moment overrides contradictory destination or observer input with its canonical state. Legacy standalone Studio links migrate to Portrait Share without restoring designer controls.
- Share opens a context-preserving dialog with three finished templates: **Portrait**, **Field Note**, and **Orbital Study**. Each has a live preview, exact-link copy with manual fallback, a real high-resolution PNG download, and a QR reopen link.
- Portrait and Field Note use deterministic static artwork; Orbital Study uses real host/sibling data and the deterministic orbital fingerprint. Missing values are omitted, and visual compression/derivation rules are disclosed.
- Raw JSON/CSV exports remain in Observatory; direct camera manipulation remains on the world canvas. Share has no sliders or template customization.
- Reduced-motion, low-power rendering, static no-WebGL journey views/reconstructions/export, loading, empty, clipboard fallback, PNG retry, and retryable data-error states are included. ISS, Moon, Solar System, and Gaia retain explicit time controls; the no-WebGL Gaia view updates actual SVG source, thread, and home coordinates with the same selected-time and observer-relative derivations.

## Documentation

- [Visual, motion, and Share system](docs/DESIGN.md)
- [Data provenance, field mapping, and evidence rules](docs/DATA.md)
- [Architecture, exports, and URL state](docs/ARCHITECTURE.md)
- [Validation results and limitations](docs/VALIDATION.md)
- [Credits](CREDITS.md)

This is a vertical slice, not a complete stellar census, live ephemeris, habitability assessment, or observed surface atlas. Exoplanet surfaces, clouds, atmospheric color/thickness, orbital phases, and some layout fallbacks are explicitly illustrative.
