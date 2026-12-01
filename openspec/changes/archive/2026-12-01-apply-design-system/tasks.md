# Tasks

## 1. Player theming API (`packages/player`)

- [x] 1.1 Read `--spite-on-accent` (default `#fff`) for clip labels on accent fills and `--spite-lane-font` (default `11px system-ui, sans-serif`) for all lane labels in `lanes.ts`. Verify with browser tests for "Defaults unchanged", "Label colour on accent" and "Lane font", which sample canvas pixels or record the font used, plus the existing element tests.
- [x] 1.2 Add a `prefers-color-scheme` change listener that redraws the structure view, added when the element connects and removed when it disconnects. Verify with a browser test that emulates a scheme flip on a paused, loaded player whose accent differs between schemes, and checks the redrawn accent.
- [x] 1.3 Document the full styling API (parts, all eight custom properties and their defaults, the redraw on scheme change) in `packages/player/README.md`. Verify each property named in the spec appears there with its default.
- [x] 1.4 Run the player's unit, browser and determinism/golden suites. Verify they all pass unchanged apart from the new tests.

## 2. Shared stylesheet (`site/public/styles/spite.css`)

- [x] 2.1 Snapshot the design system into `spite.css`:
  - tokens as a bare `:root` (Photocopy) plus a `prefers-color-scheme: dark` block (Dead channel), each setting `color-scheme`;
  - font-family custom properties using the kit's CSS names with generic fallbacks;
  - the `ss-` components and the decay pattern;
  - a header comment naming the artifact and version.

  Verify that `pnpm --filter site build` emits `dist/styles/spite.css`.
- [x] 2.2 Add site tests that parse `spite.css`:
  - every font-family stack ends in a generic family;
  - there is no `@keyframes` and no `animation` property;
  - the contrast pairs the spec names (body text on stage, muted on stage, phase and blood on stage, on-signal on signal) are at least 4.5:1 in both schemes.

  Verify the tests pass.
- [x] 2.3 Add a `/styles/(.*)` rule to `vercel.json` (`public, max-age=300, must-revalidate`), and extend the deploy check and its test so a missing rule fails. Verify with `pnpm --filter site test` and `node scripts/deploy-check.mjs`.

## 3. Player page (`site/index.html`, `site/src/main.ts`)

- [x] 3.1 Replace the inline style with links to `/styles/spite.css` and `https://use.typekit.net/rvi4wpc.css`. Rebuild the page as Marquee + rotting Placard (the title that `main.ts` sets) + `<spite-player>`, and the error box as a blood StageDirection. Verify the `player-site` scenarios still pass, and a build test finds both links in `dist/index.html`.
- [x] 3.2 Add the player theme to `spite.css`:
  - map the `--spite-*` properties to tokens;
  - Ticket `::part(play|reroll|copy)`, with `play` lit;
  - Apparatus `::part(seed|bars|time)`;
  - `::part(scrub)` accent;
  - `::part(status)` in the direction style;
  - `::part(lanes)` with `image-rendering: pixelated`.

  Verify on the dev server in light and dark that the clips are signal-coloured with on-signal labels and the play button is a lit ticket. That covers the `site-style` scenario "Player takes the site's colours".

## 4. Track pages (`site/src/track-page.ts`)

- [x] 4.1 Rewrite `renderTrackPage` markup as Marquee, rotting Placard, Apparatus, framed `<audio>`, lit download Ticket, "Hear it play live" Placard and credits list. Link the stylesheet and the kit, keep every value escaped, and keep no `script`. Verify that every `track-page` scenario still passes and that its tests check both links.
- [x] 4.2 Update the tests that match exact markup (`build.test.ts`, `dev-serve.test.ts`, `track-page.test.ts`) to match title text rather than `<h1>…</h1>` literals. Verify `pnpm --filter site test` passes.
- [x] 4.3 Check that reading text is clean: the apparatus values and credits carry none of the `ss-misreg`, `ss-glitch` or decay classes. Verify with a test on the rendered HTML.

## 5. Integration

- [x] 5.1 Run the whole workspace's checks (`pnpm -r test`, `pnpm -r typecheck`, `pnpm format:check`, `openspec validate apply-design-system --strict`). Verify they all pass.
- [x] 5.2 Open the player page and a track page on the dev server, in light and dark and at phone width (400px). Check that there's no horizontal scroll, the fonts load from the kit on localhost, and the fallbacks render with the kit blocked. Verify with a screenshot of each for review.

## Workflow follow-up

- Merge to `develop`, check the preview (fallback faces), then merge to `master` with the user's go-ahead.
- Archive the change and sync `site-style` and `web-player` into the main specs.
