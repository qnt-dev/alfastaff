# Horizontal warehouse light sweep implementation plan

**Goal:** Show the approved Lusion-inspired district preview with red buildings, a localized blue-white light sweep along the warehouse footprint, and no orange route.

**Approved design:** User approved the preceding visual audit and clarified that the pulse travels horizontally from one end of the low warehouse to the other. Red brand colours remain dominant; a blue-white pulse is explicitly allowed. Existing experimental `?clay=holo` entry remains the preview.

**Architecture:** Retain the existing Three.js renderer, merged district geometry and small bloom buffers. Project a localized sweep onto each warehouse's longest horizontal axis. Keep geometry and labels grounded in the existing data. Improve rendering quality/fallback independently of the material change.

**Constraints:** Work on the existing dirty `calls-demo` preview with a baseline copy at `C:/AlphaStaff/qa/holo-horizontal-20261029/before`. Preserve unrelated changes. No deployment, commits, push, new packages or reference assets copied into the site.

## Tasks

- [x] Update `js/clay-holo.js`: red material hierarchy, blue-white spatial sweep along low warehouse, localized ground light, road particles, depth-correct contour, remove route meshes/materials, reduce per-frame allocation.
- [x] Update `js/clay-map.js`, `js/clay-prepare.js`, `js/geo-panel.js`: lower holo-only camera, omit holo route geometry, robust flat fallback, bounded/adaptive holo quality, sensible reduced-motion redraw. Add focused behaviour checks for logic changes.
- [x] Update `js/calculators/goal.js` and `css/calculators/goal.css`: compact substantial chevrons with a real small gap to the badge; preserve controls and shift calculation.
- [x] Bump only affected asset revisions. Run syntax and relevant model/render checks.
- [x] Inspect both Sofyino objects over successive frames, light/dark calculator, mobile and console output. Verify ordinary-map isolation and reduced-motion redraw through behaviour checks. Capture review images and leave the preview open.

## Verification

`tools/holo-sweep-check.cjs` passes footprint/rotation/endpoints/travel/idle/repeat checks. `tools/clay-holo-quality-check.cjs` passes all nine behaviour cases. Six changed JS files plus the preview inline script pass syntax checks. Independent review found a GLSL portability issue, corrected by replacing negative-base `pow` squares with multiplication; final review found no blockers.

Browser: warehouse labels and animation checked for both Sofyino objects; captured successive frames show the blue band moving along the footprint and returning to red. No console warning/error in final preview. Calculator buttons verified 30→31→30, light/dark themes open. At width390, preview scrollWidth=390. QA evidence: `C:/AlphaStaff/qa/holo-horizontal-20261029/`. Physical low-end-GPU frame rate has not been measured.

Large standalone view: `tools/holo-preview.html`. The main page's existing experimental selector now respects its `clayid` parameter. Other dirty source files match baseline hashes.

Full pre-existing calculator model checks are not certified by this task: four legacy scripts failed against the current dirty calculation/data layer (`quote=null`/headcount expected44 vs22). Their calculation code was outside this visual change.

## Review focus

Sweep follows the footprint, not height; does not bleach the whole roof; only a narrow moving blue-white accent interrupts red. Orange route is absent. No camera/preparation mismatch. Failed WebGL preparation recovers to a useful flat map. Existing calculator semantics and unrelated dirty changes survive.
