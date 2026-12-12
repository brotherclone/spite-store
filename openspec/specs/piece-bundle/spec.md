# piece-bundle Specification

## Purpose

Defines the bundle that carries a piece made outside the repository (by the browser creator) into it, and `spite import`, which checks a bundle and writes its piece, lineage and stems where the existing CLI commands expect them.

## Requirements

### Requirement: Bundle contents
A bundle SHALL be a zip archive holding exactly: `manifest.json`, `lineage.json`, and `stems/<hex>.flac` for each distinct clip hash `sha256:<hex>` in the manifest's catalogue. It SHALL hold no other entries, and the manifest SHALL have no `fallback`.

#### Scenario: One stem per distinct hash
- **WHEN** a bundle is made for a manifest in which two clips share one hash
- **THEN** it holds a single `stems/<hex>.flac` for that hash

### Requirement: Bundle encoding
Every bundle entry SHALL be stored uncompressed, with a modification time of 1980-01-01 00:00:00 and no extra fields or comments, in the order `manifest.json`, `lineage.json`, then stems by ascending hex. The same manifest, lineage and stems SHALL always give the same bundle bytes.

#### Scenario: Byte-identical bundles
- **WHEN** a bundle is made twice from the same manifest bytes, lineage bytes and stems
- **THEN** both bundles have the same sha256

### Requirement: Lineage file
`lineage.json` SHALL be `{ "forkedFrom": { "piece": <id>, "version": "sha256:<hex>" } }`, with an optional `label` in `forkedFrom`. `piece` SHALL be a valid manifest id, `version` the sha256 of the parent manifest bytes that were forked, and `label` a valid version label. No other fields are allowed.

#### Scenario: Unknown field rejected
- **WHEN** a bundle's `lineage.json` has a field `author`
- **THEN** `spite import` reports the unknown field and exits 1

### Requirement: Import command
`spite import <bundle> [--pieces <dir>] [--stems <dir>]` SHALL bring a bundle's piece into the repository. `--pieces` defaults to `pieces/` and `--stems` to `.stems/`. It SHALL exit 2, printing usage, when no bundle is given, and exit 2 when the bundle can't be read.

#### Scenario: No arguments
- **WHEN** `spite import` is run with no bundle
- **THEN** it prints usage and exits 2

### Requirement: Import checks
Before writing anything, `spite import` SHALL check:
- the archive holds exactly the bundle's entries, all uncompressed;
- the manifest is valid as `spite validate` checks it, has no `fallback`, and is pinned to the running engine;
- each stem hashes to its name and decodes as a stem;
- the lineage is valid and names a different piece.

It SHALL report every problem and exit 1.

#### Scenario: Stem does not match its name
- **WHEN** a bundle's `stems/<hex>.flac` doesn't hash to `<hex>`
- **THEN** `spite import` names the entry and its actual hash, writes nothing and exits 1

#### Scenario: Stem missing
- **WHEN** a bundle lacks the stem of one of its manifest's clips
- **THEN** `spite import` names that clip and hash, writes nothing and exits 1

#### Scenario: Compressed entry
- **WHEN** a bundle entry is deflate-compressed
- **THEN** `spite import` names the entry, says bundle entries must be stored uncompressed, and exits 1

### Requirement: Import never overwrites a piece
When `<pieces>/<id>/` already exists for the manifest's id, `spite import` SHALL name it, write nothing and exit 1.

#### Scenario: Existing piece
- **WHEN** a bundle whose manifest id is `the-river-forgets-to-answer` is imported
- **THEN** `spite import` says that piece already exists, writes nothing and exits 1

### Requirement: Import output
`spite import` SHALL write the bundle's exact manifest and lineage bytes to `<pieces>/<id>/manifest.json` and `<pieces>/<id>/lineage.json`, and each stem to `<stems>/<hex>.flac`, skipping stems already present with the right hash. It SHALL print the piece id, the stems written and skipped, and the next step (`spite freeze`), then exit 0.

#### Scenario: Imported piece freezes
- **WHEN** a valid bundle is imported and `spite freeze pieces/<id>/manifest.json` is then run with store access
- **THEN** the freeze checks pass without any other file being added

#### Scenario: Existing stems skipped
- **WHEN** a bundle forked from the River is imported into a repository whose `.stems/` already holds the River's stems
- **THEN** only the swapped stems are written, and the rest are reported as skipped

#### Scenario: Stale stem in the store directory
- **WHEN** `<stems>/<hex>.flac` exists but doesn't hash to `<hex>`
- **THEN** `spite import` names the file, writes nothing and exits 1

### Requirement: Lineage stays out of the site
The site build SHALL NOT emit a piece's `lineage.json`.

#### Scenario: Not emitted
- **WHEN** a piece directory holds `lineage.json` and the site is built
- **THEN** `site/dist/pieces/<id>/` has no `lineage.json`
