# Tasks

## 1. Shared stem slicing (engine)

- [x] 1.1 Move `readWavLayout`, `readFrames` and `sliceStem` from `packages/cli/src/wavslice.ts` to `packages/engine/src/audio/wavslice.ts`, export them from the engine, and switch `pack` to import them. Verify that the existing pack and wavslice tests pass unchanged, moved to the engine's test folder where they test the moved code, and that `pnpm golden:update` leaves every golden file unchanged.
- [x] 1.2 Add an engine function that cuts a clip's stem from a source given a tempo map, start bar and bar count, built on `barFrame`, with an error that names how many whole bars the source has from the start bar. Verify with unit tests covering 7/8 at 63 bpm, a tempo change, and a source too short by one frame.
- [x] 1.3 Update `packages/engine/README.md` to list the slicing exports, and check that the example in the README compiles in a test.

## 2. Bundle package

- [x] 2.1 Scaffold `packages/bundle` (`@spite-store/bundle`): pure TypeScript with no dependencies, built with tsdown, with typecheck and vitest wired into the workspace. Verify that `pnpm build` and `pnpm typecheck` pass.
- [x] 2.2 Implement the uncompressed zip writer and reader with CRC-32 (design D3). Verify with tests that:
  - entries round-trip;
  - the writer's bytes are fixed: a checked-in sha256 for a known three-entry archive;
  - `unzip -t` accepts the output when `unzip` is available;
  - the reader rejects deflated entries, extra fields and data descriptors, naming the entry.
- [x] 2.3 Implement the lineage parser and checker. Verify with tests for a valid lineage with and without `label`, an unknown field, a bad id, a bad hash and a bad label.
- [x] 2.4 Implement `writeBundle` and `readBundle`:
  - exact entries, one stem per distinct hash, fixed order and times;
  - no `fallback`;
  - every problem reported, never only the first.

  Verify with tests for the "Bundle contents" and "Bundle encoding" scenarios and for missing, extra and misnamed entries.

## 3. `spite import`

- [x] 3.1 Add `spite import <bundle> [--pieces <dir>] [--stems <dir>]` with usage and exit codes (2 for usage or an unreadable bundle), registered in `bin.ts` and the help. Verify with CLI tests for no arguments and an unreadable file.
- [x] 3.2 Implement the import checks: archive shape, manifest validity, no fallback, a pin matching the running engine, stem hash and decode, lineage naming a different piece, and stale stem files in `--stems`. All problems are reported before anything is written (exit 1). Verify with one test per "Import checks" scenario and the stale-stem scenario, asserting that nothing was written.
- [x] 3.3 Implement the write order from design D8: stems by temporary name and rename, a non-recursive `mkdir` of the piece directory, then the manifest and lineage bytes. Report written and skipped stems and the `spite freeze` next step. Verify with tests for the existing-piece, existing-stems-skipped and successful-import scenarios, comparing the written bytes with the bundle.
- [x] 3.4 Verify the "Imported piece freezes" scenario: a test imports a bundle and runs `spite freeze`'s pre-upload checks against the result with a stub store.
- [x] 3.5 Document `spite import` in `packages/cli/README.md`, covering the bundle, the checks, the write order and the next step. Verify that the documented command runs as written against a test bundle.

## 4. Fork, swap and lineage logic (site modules)

- [x] 4.1 Refactor `loadPiece` in `site/src/url.ts` to also return the loaded manifest bytes, the resolved version hash (or null) and its label. Verify that the existing `url.test.ts` passes and that new assertions cover the extra fields for a label, a hash, `working` and an unfrozen piece.
- [x] 4.2 Implement the fork transform (design D4): id and title replaced in place, `fallback` removed, `engine` set or inserted after `specVersion`, two-space JSON with a trailing newline, plus id and title checks against the parent. Verify with tests for the "Fork contents" and "Bad id refused" scenarios, including key order and byte-exact output.
- [x] 4.3 Implement lineage creation from parent bytes, hash and label. Verify with tests for the two "Fork lineage" scenarios.
- [x] 4.4 Implement the swap: choose the exact WAV path or the decoded path (decoding is passed in as a function), cut the range with the engine function from 1.2, encode, hash, and replace only the clip's `hash`. Verify with tests:
  - "Clip hash replaced" and "File too short";
  - "Same bytes as spite pack": the same WAV through the swap and through the pack code gives the same sha256;
  - the decoded path, given fixed float samples, quantizes with `quantize24` and encodes as 24-bit;
  - more than 2 channels is refused.
- [x] 4.5 Verify "Swapped stems change no decision" with an engine-level test: realize the River and a fork with `cello-close-1` swapped, for seeds `ox-bow`, `0` and `spite-store` at 64 bars, and compare the traces with only that clip's hash substituted.

## 5. Draft storage and preview plumbing (site modules)

- [x] 5.1 Implement the draft store (design D5): IndexedDB `drafts` and `stems`, falling back to memory on the first failure with a flag the page reads, deletion of unreferenced stems, and refusal of a fork id that already has a draft. Verify with tests using `fake-indexeddb` as a dev dependency only, plus a test where every access throws.
- [x] 5.2 Implement the preview `fetchImpl` (design D6): `/create/draft.json`, local stems by hex, otherwise network. Verify with tests that the swapped stem is served locally and that an unknown hash goes to the passed-in `fetch`.
- [x] 5.3 Implement export (design D9): distinct hashes, local or fetched stems with sha256 checks, `writeBundle`, and every bad stem named. Verify with tests for "Bundle holds every stem", "Missing stem" and "Reproducible export", using a stub `fetch`.

## 6. Pages

- [x] 6.1 Add `site/create/index.html` as a second Vite entry with `site/src/create/main.ts`. Extend the nav plugin so the creator page gets the nav with no current link. Verify with a build test that `site/dist/create/index.html` exists, links `/styles/spite.css`, and has the nav without `aria-current`, and a dev-serve test that `/create/` answers 200.
- [x] 6.2 Build the creator page UI in the design system:
  - the fork form (id and title) and the error display;
  - the draft list with continue and delete;
  - a clip list with a swap control for each clip (file, start bar, tail 0 to 8), the decoded-file warning and the storage notice;
  - the preview player with seed and bars;
  - the export button with progress.

  Keep logic in the tested modules from groups 4 and 5. Verify by running the page in the dev server and walking through fork, swap, preview and export in a browser.
- [x] 6.3 Add the fork link to the player page (the "Fork link" requirement) through a `showForkLink` dependency of `startPage`, never shown after an error. Verify with `url.test.ts` cases for each "Fork link" scenario and the build test for the link's markup.
- [x] 6.4 Add any creator styles to `site/public/styles/spite.css` using the design system's tokens. Verify that `style.test.ts` passes and the page matches the design system in light and dark themes.

## 7. End-to-end checks

- [x] 7.1 Add a Playwright test against the dev server that:
  - opens the River's fork link and forks it as `river-remix`;
  - swaps `cello-close-1` with a generated 48 kHz 24-bit WAV;
  - checks that the preview enables play with no network request for the new stem;
  - reloads and continues the draft;
  - exports and runs `spite import` on the download into a temporary repository copy;
  - checks that `spite validate` exits 0.

  Verify that it passes in Chromium.
- [x] 7.2 Verify the "No other requests" scenario in the same Playwright run by recording every request and asserting each one's origin and path.
- [x] 7.3 Run `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `openspec validate creator-swap-clip --strict`, and verify that all pass.

## Workflow follow-up

- Try the creator as a newcomer: fork the River, swap a clip with your own recording, export, import, then freeze and deploy. Feed back before slice 2.
- Archive the change after review, and sync the `piece-creator`, `piece-bundle` and `player-site` specs.

## 8. Follow-ups from review

- [x] 8.1 Reserve the static page slug `create`, with a test; verify: `pages/create.md` fails the build naming the file
- [x] 8.2 Have Prettier ignore imported manifests and lineage but still check pieces written in the repository; verify: an imported piece in `pieces/` passes `pnpm format:check`
