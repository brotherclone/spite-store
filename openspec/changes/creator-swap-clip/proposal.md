# Proposal

## Why

Spite Store's idea, pieces that many people make, fork and combine, can't be tested while the only way to make a piece is to hand-write a manifest and a pack file and run the CLI. This change builds the thinnest version of a creator: in the browser, fork a piece, swap one clip's audio for your own, hear it, and take it to the live site through the CLI that already publishes pieces. It tests the whole path end to end before any editing depth, accounts or uploads are built.

## What Changes

- **A creator page at `/create/`**: a static page, with no server and no sign-in. It opens from a new "Fork this piece" link on the player page, which forks the exact version being played.
- **Forking**: the creator copies the parent's manifest under a new id and title that the creator chooses. It drops the parent's `fallback` (a recording of the parent, not the fork), pins the fork to the running engine's formats and records what it was forked from.
- **Swapping one clip**: for any clip, the creator chooses an audio file, a start bar and a tail. The page cuts the stem with the same bar-to-frame rule `spite pack` uses, encodes it with the engine's canonical FLAC encoder and replaces the clip's hash.
  - A 48 kHz, 16- or 24-bit WAV gives the stem `spite pack` would make, byte for byte.
  - Any other file the browser can decode is accepted with a warning that its stem may differ between browsers.
- **Preview**: the real `<spite-player>` plays the draft, with the swapped stems served from the browser, and lets you reroll seeds.
- **Drafts**: drafts and their stems are kept in the browser between visits. Without browser storage, the page still works for one visit and says so.
- **Export**: the creator downloads the draft as a bundle. The bundle is an uncompressed zip holding the manifest, every stem the piece references (fetched and checked when not local) and `lineage.json`.
- **`spite import <bundle>`**: a new CLI command. It checks the bundle (hashes, stems, manifest, lineage) and writes `pieces/<id>/manifest.json`, `pieces/<id>/lineage.json` and the stems into `.stems/`. It never overwrites an existing piece. After that, the existing `spite freeze` takes the piece live.
- **The WAV slicing code moves from the CLI into the engine** so the browser and `spite pack` share one implementation. `spite pack`'s behaviour is unchanged.

## Out of scope

- **Editing beyond one clip's audio**: adding or removing clips, editing slots, pools, sections, transitions, tempo, meter, gain, pan, excludes or the form envelope.
- **A blank new piece.** Every piece starts as a fork.
- **Everything server-side (Stage 2)**: accounts, sign-in, uploads from the browser, a database, server-side hash checks, user-scoped piece ids, quotas, moderation and takedown.
- **Fallback recordings, tracks, releases and essays for forks.** These keep using the existing CLI commands.
- **Showing fork history on the site.** Lineage is recorded, not displayed.
- **Combining ("mashing") two pieces.**
- **The synthesizer for generated test material.** It's a separate change.

## Capabilities

### New Capabilities

- `piece-creator`: the browser creator. Covers the page, forking a piece, swapping a clip's audio, previewing a draft, keeping drafts and exporting a bundle.
- `piece-bundle`: the bundle format and `spite import`. Covers how a piece made outside the repository is checked and brought in, together with its lineage.

### Modified Capabilities

- `player-site`: the player page gains a "Fork this piece" link to the creator, naming the piece and the version being played.
- `editorial`: `create` becomes a reserved static page slug, so no page can clash with the creator.

## Impact

- **Site**: a new Vite HTML entry for `/create/` and its scripts, plus the fork link on the player page. Nav and editorial pages are unchanged, except that a static page can't be called `create`.
- **Engine**: gains the WAV layout and slicing functions now in `packages/cli/src/wavslice.ts`, exported for the browser. Decision paths, `TRACE_FORMAT` and `RENDER_FORMAT` are unchanged.
- **Player**: no behaviour change. Previews use its existing `fetchImpl` hook.
- **CLI**: a new `import` command. `pack` now imports the slicing code from the engine.
- **Repository**: imported pieces add `lineage.json` beside their manifest. The site build doesn't emit it. Prettier ignores imported manifests, which keep the bundle's exact bytes.
- **Dependencies**: none at runtime. The zip reader and writer are small, handle only uncompressed archives and are written in-repo, in a new `@spite-store/bundle` workspace package. `fake-indexeddb` is added as a test-only dev dependency.
