# Unified object maps

User-approved scope: use the accepted rf8 red city map for every catalog object. Close the complete selected warehouse perimeter. Remove obsolete map designs and their selectors from the serving code. Keep a red regional fallback when WebGL is unavailable. No commit or push in this task. Preserve unrelated dirty work.

1. Snapshot rf8 and inspect catalog coverage.
2. Migrate canonical map data with explicit selected warehouse identities; preserve verified Sofyino sectors and sources. Generate company/location roof marks for all active objects.
3. Make the accepted renderer the only 3D path. Remove old themes, shadows, orange routes, legacy pins and experimental dataset redirects. Preserve loading, resource disposal, quality limits and reduced motion.
4. Close perimeter boundaries per warehouse identity. Fit roof marks to actual polygons and keep neon blue edge pulse / matte red roofs / accepted road motion.
5. Use the new renderer on every website page. Update the all-object review page and obsolete test expectations.
6. Run data, geometry, rendering/lifecycle tests and inspect representative live scenes plus all-object coverage. Independently review integration.

File ownership: root owns clay-holo.js and perimeter/roof-placement tests. Integration agent owns clay-map.js, clay-prepare.js, clay-worker.js and renderer-loader tests. Data agent owns map generators, data/clay, roof assets and their generation/coverage tests. UI agent owns geo-panel.js, main.js, preview HTML, page asset revisions and hover integration tests. Shared-file changes must be coordinated.

Ruling: shared boundaries between separate company sectors remain visible so each selected perimeter closes. Edges internal to the same joined warehouse remain hidden.
Ruling: archived rf8 files live outside the serving repository in C:/AlphaStaff/qa/unified-object-maps-20261029/before.

## Verification outcome

- All 22 active catalog maps use canonical files and the single city renderer. The 49 selected roofs retain every exterior perimeter segment; same-identity interior seams are excluded. Every selected disconnected component receives the pulse and hover target.
- Eight focused map checks passed: map-perimeter-check, holo-roof-brand-check, holo-render-check, holo-sweep-check, new-hover-check, clay-holo-quality-check (18 cases), unified-map-data-check and holo-address-check. JavaScript and inline preview/test script syntax plus diff whitespace checks passed.
- Independent source review found no blocking defects. All 22 live preview selections were captured individually after browser paint; standalone preview console had no warnings/errors. Desktop site verified in a 1920px iframe. Full Major callout stayed inside a 375px preview.
- Live worker/resource test passed all eight cases (10 preparation jobs, maximum 3 tracked retained bitmaps in that run). Cancellation, resize races, failed fetch recovery and unsupported-worker fallback exercised.
- Live responsiveness threshold DID NOT PASS: isolated run max frame gap1005.9ms, median17.6ms, max synchronous map.render37.1ms, long-task observer0, no page errors. A no-render control had median5.9ms/max258.9ms. These measurements do not establish stable30/60fps or performance on a low-end computer. The1s gaps are not assigned a proven cause. Accepted rf8 background geometry/render path did not grow in this migration. The inherited adaptation ignores intervals>=200ms; no speculative visual/quality change was made.
- Other calculator tests retain pre-existing failures: calc-extension-shifts, calc-goal-feasibility, calc-source-model (null quote), employer-headcount (20/22 vs40/44). Calculator files were not edited for this map task.
- Published Market/Ozon vectors are retained. Other companies use outlined company/location typography, explicitly identified as typographic-identity in metadata. No new tenant/ownership audit is claimed outside verified Sofyino sectors.
- Obsolete map renderers, themes, parity snapshots, special holo datasets and inactive Kinel runtime data were archived outside the serving repository. Historical business configuration and unrelated dirty work remain. No commit or push.

Evidence: C:/AlphaStaff/qa/unified-object-maps-20261029/live and before/retired siblings.
